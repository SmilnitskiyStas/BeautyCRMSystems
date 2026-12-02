using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Application.Features.BeautyCoupons;
using BeautyCrm.Infrastructure.AI.Beauty.Conversations;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Infrastructure.Data.Entities;
using BeautyCrm.Infrastructure.Data.Tenancy;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace BeautyCrm.Infrastructure.Integrations.Channels;

/// <summary>beauty_channels.type ("facebook") -> id адаптера ("messenger").</summary>
public static class ChannelTypeMap
{
    public static string ToAdapterId(string type) =>
        string.Equals(type, "facebook", StringComparison.OrdinalIgnoreCase) ? ChannelIds.Messenger : type.ToLowerInvariant();
}

/// <summary>Канал, визначений за beauty_channels.id (tenant береться з каналу, не з запиту).</summary>
public sealed record ResolvedChannel(Guid TenantId, Guid ChannelId, string Type, ChannelCredentials Credentials);

/// <summary>
/// Ambient (AsyncLocal) контекст поточного каналу: адаптери — singleton і запитують секрети через
/// IChannelCredentialsProvider.Get(channelType), тож секрети поточного запиту передаються так, а не через DI scope.
/// </summary>
public sealed class ChannelRequestContext
{
    private static readonly AsyncLocal<ResolvedChannel?> Current = new();
    public ResolvedChannel? Value => Current.Value;

    public IDisposable Begin(ResolvedChannel channel)
    {
        var previous = Current.Value;
        Current.Value = channel;
        return new Scope(previous);
    }

    private sealed class Scope(ResolvedChannel? previous) : IDisposable
    {
        public void Dispose() => Current.Value = previous;
    }
}

public sealed class AmbientChannelCredentialsProvider(ChannelRequestContext context) : IChannelCredentialsProvider
{
    public ChannelCredentials? Get(string channel) =>
        context.Value is { } c && string.Equals(c.Type, channel, StringComparison.OrdinalIgnoreCase) ? c.Credentials : null;
}

/// <summary>
/// Визначає tenant вхідного webhook за id каналу. Окреме з'єднання + транзакційний app.channel_id,
/// який відкриває лише політику channel_webhook_lookup (SELECT одного рядка beauty_channels); решта таблиць
/// лишається під RLS. Секрети розшифровуються тут.
/// </summary>
public sealed class ChannelDirectory(IConfiguration config, ISecretProtector secrets)
{
    public async Task<ResolvedChannel?> ResolveAsync(string channelType, Guid channelId, CancellationToken ct)
    {
        var cs = config.GetConnectionString(DataServiceExtensions.ConnectionStringName)
            ?? throw new InvalidOperationException("Connection string 'Default' is not configured.");
        await using var conn = new NpgsqlConnection(cs);
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        await using (var set = new NpgsqlCommand("SELECT set_config('app.channel_id', @id, true)", conn, tx))
        {
            set.Parameters.AddWithValue("id", channelId.ToString());
            await set.ExecuteNonQueryAsync(ct);
        }

        await using var cmd = new NpgsqlCommand(
            "SELECT tenant_id, type, credentials_encrypted, is_active FROM beauty_channels WHERE id = @id", conn, tx);
        cmd.Parameters.AddWithValue("id", channelId);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;

        var tenantId = reader.GetGuid(0);
        var type = ChannelTypeMap.ToAdapterId(reader.GetString(1));
        var encrypted = reader.IsDBNull(2) ? null : reader.GetString(2);
        var active = reader.GetBoolean(3);
        if (!active || !string.Equals(type, ChannelTypeMap.ToAdapterId(channelType), StringComparison.OrdinalIgnoreCase)) return null;

        return Resolved(tenantId, channelId, type, encrypted);
    }

    /// <summary>
    /// §36.4 п. 6: канал за (type, external_account_id) для спільного Meta-webhook. Викликати ЛИШЕ після перевірки підпису.
    /// Окреме з'єднання; транзакційні app.channel_lookup_* відкривають лише політику channel_external_lookup (один рядок).
    /// Це єдине місце коду, яке ставить ці GUC. Неактивний канал = null.
    /// </summary>
    /// <param name="dbType">beauty_channels.type.</param>
    public async Task<ResolvedChannel?> ResolveByExternalAsync(string dbType, string externalAccountId, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(dbType) || string.IsNullOrEmpty(externalAccountId)) return null;
        var cs = config.GetConnectionString(DataServiceExtensions.ConnectionStringName)
            ?? throw new InvalidOperationException("Connection string 'Default' is not configured.");
        await using var conn = new NpgsqlConnection(cs);
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        await using (var set = new NpgsqlCommand(
            "SELECT set_config('app.channel_lookup_type', @t, true), set_config('app.channel_lookup_external_id', @k, true)", conn, tx))
        {
            set.Parameters.AddWithValue("t", dbType);
            set.Parameters.AddWithValue("k", externalAccountId);
            await set.ExecuteNonQueryAsync(ct);
        }

        await using var cmd = new NpgsqlCommand(
            "SELECT id, tenant_id, credentials_encrypted, is_active FROM beauty_channels WHERE type = @t AND external_account_id = @k", conn, tx);
        cmd.Parameters.AddWithValue("t", dbType);
        cmd.Parameters.AddWithValue("k", externalAccountId);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct) || !reader.GetBoolean(3)) return null;
        return Resolved(reader.GetGuid(1), reader.GetGuid(0), ChannelTypeMap.ToAdapterId(dbType), reader.IsDBNull(2) ? null : reader.GetString(2));
    }

    private ResolvedChannel Resolved(Guid tenantId, Guid channelId, string type, string? encrypted)
    {
        var c = ChannelSecrets.Read(secrets, encrypted);
        return new ResolvedChannel(tenantId, channelId, type, new ChannelCredentials(c.Token, c.WebhookSecret, c.AppSecret, c.VerifyToken));
    }
}

public sealed record WebhookIngestResult(WebhookOutcome Outcome, int NewMessages = 0, bool ChannelNotFound = false, string? Challenge = null);

/// <summary>Повний вхідний потік: channelId -> tenant (SetTenant) -> секрети -> перевірка підпису -> збереження -> черга.</summary>
public sealed class WebhookIngestService(
    ChannelDirectory directory, TenantContext tenant, ChannelRequestContext context, InboundWebhookService inbound, ChannelRegistry registry)
{
    public async Task<WebhookIngestResult> HandleAsync(string channelType, Guid channelId, WebhookRequest req, string body, CancellationToken ct)
    {
        var channel = await directory.ResolveAsync(channelType, channelId, ct);
        if (channel is null) return new(WebhookOutcome.UnknownChannel, ChannelNotFound: true);

        tenant.SetTenant(channel.TenantId); // до першого запиту до БД через EF у цьому scope
        using var _ = context.Begin(channel);
        var result = await inbound.HandleAsync(channel.Type, req, body, ct);
        return new(result.Outcome, result.NewMessages);
    }

    /// <summary>Meta GET handshake (hub.challenge); null = не пройдено/не підтримується.</summary>
    public async Task<string?> VerifyChallengeAsync(string channelType, Guid channelId, WebhookRequest req, CancellationToken ct)
    {
        var channel = await directory.ResolveAsync(channelType, channelId, ct);
        if (channel is null) return null;
        using var _ = context.Begin(channel);
        return registry.Find(channel.Type) is InstagramAdapter ig ? ig.VerifyChallenge(req) : null;
    }
}

/// <summary>Надсилання вихідного повідомлення (outbox): tenant + секрети каналу -> OutboxProcessor.</summary>
public sealed class OutboundDispatcher(
    BeautyDbContext db, TenantContext tenant, ChannelRequestContext context, ISecretProtector secrets, OutboxProcessor processor)
{
    public async Task<OutboxResult> DispatchAsync(Guid tenantId, Guid messageId, CancellationToken ct)
    {
        tenant.SetTenant(tenantId);
        var ch = await db.Messages.AsNoTracking().Where(m => m.Id == messageId)
            .Select(m => m.Conversation!.Channel!).FirstOrDefaultAsync(ct);
        if (ch is null) return OutboxResult.NotFound;
        if (!ch.IsActive)
        {
            // §22.5: вимкнений канал - постійна помилка з кодом; повідомлення не повторюється. draft/sent не чіпаємо.
            await db.Messages.Where(m => m.Id == messageId && (m.Status == "sending" || m.Status == "pending"))
                .ExecuteUpdateAsync(s => s.SetProperty(m => m.Status, "failed").SetProperty(m => m.LastError, ChannelSendCodes.ChannelInactive)
                    .SetProperty(m => m.UpdatedAt, DateTimeOffset.UtcNow), ct);
            return OutboxResult.Failed;
        }
        var c = ChannelSecrets.Read(secrets, ch.CredentialsEncrypted);
        using var _ = context.Begin(new ResolvedChannel(tenantId, ch.Id, ChannelTypeMap.ToAdapterId(EnumText<ChannelType>.ToDb(ch.Type)),
            new ChannelCredentials(c.Token, c.WebhookSecret, c.AppSecret, c.VerifyToken)));
        return await processor.ProcessAsync(messageId, ct);
    }
}

/// <summary>Реалізація IChannelMessageRepository над beauty_conversations / beauty_messages.</summary>
public sealed class EfChannelMessageRepository(
    BeautyDbContext db, ChannelRequestContext context, ChatPhoneOptions? phone = null,
    InboundUnsubscribeHandler? unsubscribe = null, ChatAssistantOptions? assistant = null,
    ConversationSignals? signals = null, TimeProvider? clock = null) : IChannelMessageRepository
{
    private const string UniqueViolation = "23505";
    private const string MessageKeyIndex = "ix_beauty_messages_tenant_id_idempotency_key";
    private const string ConversationChatIndex = "ix_beauty_conversations_tenant_id_channel_id_external_chat_id";

    /// <summary>"{channel}:{channelId:N}:{externalMessageId}" (&lt;= 300 символів у колонці).</summary>
    internal static string InboundKey(Guid channelId, InboundMessage m) => $"{m.Channel}:{channelId:N}:{m.ExternalMessageId}";

    public async Task<IReadOnlyList<InboundMessage>> SaveInboundAsync(IReadOnlyList<InboundMessage> messages, CancellationToken ct)
    {
        var channel = context.Value ?? throw new InvalidOperationException("No channel context for inbound messages.");
        var fresh = new List<InboundMessage>();
        bool? aiWillHandle = null;
        foreach (var m in messages)
        {
            if (m.AckOnly) continue; // ack-only callback не зберігається (§23.4)
            // Ключ дедуплікації включає channelId: два канали одного tenant (два боти) можуть мати однакові chat_id:message_id.
            var key = InboundKey(channel.ChannelId, m);
            for (var attempt = 1; ; attempt++)
            {
                if (await db.Messages.AnyAsync(x => x.IdempotencyKey == key, ct)) break;
                aiWillHandle ??= await AiWillHandleAsync(channel.ChannelId, ct);
                try
                {
                    fresh.Add(await InsertInboundAsync(channel.ChannelId, key, m, aiWillHandle.Value, ct));
                    break;
                }
                catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: UniqueViolation, ConstraintName: MessageKeyIndex })
                {
                    db.ChangeTracker.Clear(); // конкурентна повторна доставка того ж webhook
                    break;
                }
                catch (DbUpdateException ex) when (attempt < 3
                    && ex.InnerException is PostgresException { SqlState: UniqueViolation, ConstraintName: ConversationChatIndex })
                {
                    // Паралельна доставка іншого повідомлення нового клієнта вже створила розмову: перечитати її й повторити вставку.
                    db.ChangeTracker.Clear();
                }
            }
        }
        if (fresh.Count > 0) await TouchLastInboundAsync(channel.ChannelId, ct);
        return fresh;
    }

    /// <summary>Розмова (за потреби) + повідомлення + наслідки прийому в одній транзакції.</summary>
    private async Task<InboundMessage> InsertInboundAsync(Guid channelId, string key, InboundMessage m, bool aiWillHandle, CancellationToken ct)
    {
        var conv = await db.Conversations.FirstOrDefaultAsync(c => c.ChannelId == channelId && c.ExternalChatId == m.ExternalConversationId, ct);
        if (conv is null)
            db.Conversations.Add(conv = new Conversation { Id = Guid.NewGuid(), ChannelId = channelId, ExternalChatId = m.ExternalConversationId });
        if (conv.LastMessageAt is null || m.ReceivedAt > conv.LastMessageAt) conv.LastMessageAt = m.ReceivedAt;
        // §36.6: ім'я відправника - недовірений ввід; EF пише колонку лише коли значення змінилось
        if (m.SenderName is not null) conv.ContactDisplayName = ConversationTurnProcessor.SafeProfileName(m.SenderName);
        var isContact = m.Kind == InboundKinds.Contact;
        // TASK-768 (§25.4): verdict зі списку; номер лише для own, лише у форматі E.164 (CHECK) і лише при ChatPhone:Enabled.
        // Валідуємо до INSERT: порушення CHECK віддало б рядок з номером у PostgresException.Detail.
        var verdict = !isContact ? null : m.ContactVerdict is ContactVerdicts.Own or ContactVerdicts.Invalid ? m.ContactVerdict : ContactVerdicts.Foreign;
        if (verdict == ContactVerdicts.Own && !ContactPhoneNormalizer.IsE164(m.ContactPhone)) verdict = ContactVerdicts.Invalid;
        // TASK-790 (H1): відписка на вході, транзакційно з прийомом, незалежно від ШІ-конвеєра. Конвеєр вимкнено - повідомлення processed (мовчки).
        var unsub = unsubscribe is null ? InboundUnsubscribeKind.None
            : InboundUnsubscribeHandler.Classify(m, conv.PendingPrompt == ReminderChoiceMenu.PromptKind
                && conv.PendingPromptExpiresAt is { } pe && m.ReceivedAt < pe);
        // §36.6: відписка, яку ШІ не обробить, - processed (мовчки); решта без ШІ - held і «потрібна відповідь»
        var status = aiWillHandle ? "received" : unsub != InboundUnsubscribeKind.None ? "processed" : "held";
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        var messageId = Guid.NewGuid();
        db.Messages.Add(new Message
        {
            Id = messageId, ConversationId = conv.Id, Direction = MessageDirection.Inbound, SenderType = MessageSenderType.Client,
            // TASK-790 (L10): held бачить менеджер - код купона маскується так само, як у HoldAsync конвеєра.
            Body = isContact ? InboundKinds.ContactBody : status == "held" && m.Kind == InboundKinds.Text ? CouponCodeMasker.Mask(m.Text) : m.Text,
            Kind = m.Kind, ExternalMessageId = m.ExternalMessageId, SentAt = m.ReceivedAt, Status = status,
            IdempotencyKey = key,
            // TASK-750 (§23.4): лише для kind=callback (CHECK ck_beauty_messages_callback_fields); callback_data = null, якщо формат невалідний.
            CallbackData = m.Kind == InboundKinds.Callback ? m.CallbackData : null,
            CallbackMessageRef = m.Kind == InboundKinds.Callback ? m.CallbackMessageRef : null,
            ContactVerdict = verdict,
            ContactPhone = verdict == ContactVerdicts.Own && phone is { Enabled: true } ? m.ContactPhone : null,
        });
        await db.SaveChangesAsync(ct);
        if (status == "held")
        {
            var now = (clock ?? TimeProvider.System).GetUtcNow();
            await db.Conversations.Where(c => c.Id == conv.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.AwaitingStaffSince, c => c.AwaitingStaffSince ?? now), ct);
        }
        if (unsub != InboundUnsubscribeKind.None) await unsubscribe!.ApplyAsync(conv.Id, conv.ClientId, m, unsub, ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return m with { ConversationId = conv.Id, MessageId = messageId };
    }

    /// <summary>§36.3: last_inbound_at не частіше разу на хвилину. Best-effort: повідомлення вже збережені, черга важливіша.</summary>
    private async Task TouchLastInboundAsync(Guid channelId, CancellationToken ct)
    {
        var now = (clock ?? TimeProvider.System).GetUtcNow();
        var stale = now.AddMinutes(-1);
        try
        {
            await db.Channels.Where(c => c.Id == channelId && (c.LastInboundAt == null || c.LastInboundAt < stale))
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.LastInboundAt, now), ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException && db.Database.CurrentTransaction is null) { }
    }

    private IQueryable<Channel> ChannelOfMessage(Guid messageId) =>
        db.Channels.Where(c => db.Messages.Any(m => m.Id == messageId && m.Conversation!.ChannelId == c.Id));

    /// <summary>§36.6: глобальний вимикач, активний канал, можливість aiAssistant і assistant.enabled на каналі.</summary>
    private async Task<bool> AiWillHandleAsync(Guid channelId, CancellationToken ct)
    {
        if (assistant is not { Enabled: true }) return false;
        var ch = await db.Channels.AsNoTracking().Where(c => c.Id == channelId)
            .Select(c => new { c.Type, c.IsActive, c.Settings }).FirstOrDefaultAsync(ct);
        return ch is { IsActive: true } && ChannelCapabilities.For(EnumText<ChannelType>.ToDb(ch.Type)).AiAssistant
            && ConversationTurnProcessor.ChannelAssistantEnabled(ch.Settings);
    }

    public async Task<OutboxItem?> GetOutboxItemAsync(Guid messageId, CancellationToken ct)
    {
        var row = await db.Messages.AsNoTracking()
            .Where(m => m.Id == messageId && m.Direction == MessageDirection.Outbound)
            .Select(m => new
            {
                m.Body, m.Actions, m.Status, m.Attempts, m.ConversationId, Type = m.Conversation!.Channel!.Type, m.Conversation.ExternalChatId,
                LastInbound = db.Messages.Where(x => x.ConversationId == m.ConversationId && x.Direction == MessageDirection.Inbound)
                    .Max(x => (DateTimeOffset?)x.SentAt),
            }).FirstOrDefaultAsync(ct);
        if (row is null) return null;
        var status = row.Status switch { "pending" or "sending" => OutboxStatus.Pending, "failed" => OutboxStatus.Failed, _ => OutboxStatus.Sent };
        return new OutboxItem(
            new OutboundMessage(messageId, ChannelTypeMap.ToAdapterId(EnumText<ChannelType>.ToDb(row.Type)), row.ExternalChatId, row.Body, row.LastInbound,
                signals?.TakeActionsOverride(messageId) ?? ChatActionLayout.TryParse(row.Actions)), // §28.9: inline-розкладка з відстанями - лише з пам'яті
            status, row.Attempts);
    }

    public Task MarkSentAsync(Guid messageId, CancellationToken ct) => MarkSentAsync(messageId, null, ct);

    /// <summary>status=sent + sent_at + external_message_id одним UPDATE (§23.4). Id каналу не затирається, якщо квитанція порожня.</summary>
    public async Task MarkSentAsync(Guid messageId, string? externalMessageId, CancellationToken ct)
    {
        var ext = externalMessageId is { Length: > 0 } e ? (e.Length > 256 ? e[..256] : e) : null;
        var now = DateTimeOffset.UtcNow;
        await db.Messages.Where(x => x.Id == messageId).ExecuteUpdateAsync(s => s
            .SetProperty(x => x.Status, "sent").SetProperty(x => x.LastError, (string?)null).SetProperty(x => x.SentAt, now)
            .SetProperty(x => x.ExternalMessageId, x => ext ?? x.ExternalMessageId)
            .SetProperty(x => x.UpdatedAt, now), ct);
        // §36.3: успішна відправка знімає лише помилки токена; збій підписки на події вона не виправляє.
        await ChannelOfMessage(messageId)
            .Where(c => c.LastError == ChannelSendCodes.TokenInvalid || c.LastError == ChannelSendCodes.TokenMissing)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.LastError, (string?)null).SetProperty(c => c.LastErrorAt, (DateTimeOffset?)null), ct);
    }

    public async Task MarkAttemptFailedAsync(Guid messageId, int attempts, string error, bool final, CancellationToken ct)
    {
        var m = await db.Messages.FirstAsync(x => x.Id == messageId, ct);
        m.Attempts = attempts; m.LastError = error.Length > 1000 ? error[..1000] : error; m.Status = final ? "failed" : "pending";
        await db.SaveChangesAsync(ct);
        if (final && error is ChannelSendCodes.TokenInvalid or ChannelSendCodes.TokenMissing)
        {
            var now = DateTimeOffset.UtcNow;
            await ChannelOfMessage(messageId)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.LastError, error).SetProperty(c => c.LastErrorAt, now), ct);
        }
    }
}

/// <summary>
/// IChannelQueue без Redis: вхідні/вихідні повідомлення вже збережені в БД (status pending/received), тому
/// черга лише логує. Продюсер BullMQ (Redis) — окреме рішення (відкрите питання), підміняється реєстрацією.
/// </summary>
public sealed class DeferredChannelQueue(ILogger<DeferredChannelQueue> log) : IChannelQueue
{
    public Task EnqueueInboundAsync(IReadOnlyList<InboundMessage> messages, CancellationToken ct)
    {
        log.LogInformation("Inbound stored, {Count} message(s) await consumers (no queue producer configured)", messages.Count);
        return Task.CompletedTask;
    }

    public Task ScheduleOutboxRetryAsync(Guid messageId, TimeSpan delay, CancellationToken ct)
    {
        log.LogInformation("Outbox retry for {MessageId} due in {Delay}; message stays 'pending' in DB", messageId, delay);
        return Task.CompletedTask;
    }
}
