using BeautyCrm.Application.Features.BeautyCommon;

namespace BeautyCrm.Application.Features.BeautyChannels;

/// <summary>Секрети ніколи не повертаються: лише маска токена (останні 4 символи) і прапорець наявності webhook-секрету.</summary>
public sealed record ChannelDto(
    Guid Id, string Type, string Name, Guid? LocationId, bool IsActive, string MaskedToken, bool HasWebhookSecret,
    string? SettingsJson, string WebhookPath, bool HasAppSecret = false, bool HasVerifyToken = false,
    ChannelCapabilities? Capabilities = null, string? ExternalAccountId = null, string? ExternalAccountLabel = null,
    DateTimeOffset? ExternalAccountVerifiedAt = null, DateTimeOffset? LastInboundAt = null, string? LastError = null,
    DateTimeOffset? LastErrorAt = null);

/// <summary>
/// Token/WebhookSecret/AppSecret/VerifyToken = null: залишити наявне значення. Instagram/Messenger: AppSecret — ключ HMAC підпису
/// POST, VerifyToken — токен GET-handshake; це РІЗНІ значення (WebhookSecret для них не використовується). Telegram: WebhookSecret
/// генерує лише сервер; непорожнє значення від клієнта = 422 secret_not_applicable.
/// </summary>
public sealed record UpsertChannelRequest(
    string? Type, string Name, Guid? LocationId, bool IsActive, string? Token, string? WebhookSecret, string? SettingsJson,
    string? AppSecret = null, string? VerifyToken = null, string? ExternalAccountId = null);

/// <summary>Рядок каналу без секретів; Last4 — для маски.</summary>
public sealed record ChannelRecord(
    Guid Id, string Type, string Name, Guid? LocationId, bool IsActive, string? Last4, bool HasWebhookSecret, string? SettingsJson,
    bool HasAppSecret = false, bool HasVerifyToken = false, string? ExternalAccountId = null, string? ExternalAccountLabel = null,
    DateTimeOffset? ExternalAccountVerifiedAt = null, DateTimeOffset? LastInboundAt = null, string? LastError = null,
    DateTimeOffset? LastErrorAt = null,
    // Акаунт, відключений раніше: лише для перевірки зміни акаунта; у DTO не потрапляє.
    string? PreviousExternalAccountId = null);

public interface IChannelSettingsStore
{
    Task<IReadOnlyList<ChannelRecord>> ListAsync(CancellationToken ct);
    Task<ChannelRecord?> GetAsync(Guid id, CancellationToken ct);
    Task<bool> LocationExistsAsync(Guid locationId, CancellationToken ct);
    /// <summary>
    /// Шифрує секрети; створює канал, якщо id не існує (тоді Type обов'язковий). Null = id уже зайнятий (в іншому tenant).
    /// <paramref name="account"/> (лише після whoami, ніколи з запиту) прив'язує акаунт і очищає last_error.
    /// </summary>
    /// <exception cref="ExternalAccountInUseException">Акаунт прив'язаний до іншого каналу.</exception>
    Task<ChannelRecord?> UpsertAsync(Guid id, UpsertChannelRequest req, ChannelAccount? account, CancellationToken ct);
    Task<bool> HasConversationsAsync(Guid channelId, CancellationToken ct);
    /// <summary>§36.3: is_active=false, токен видаляється, external_account_* = null. false = каналу немає (у цього tenant).</summary>
    Task<bool> DisconnectAsync(Guid id, CancellationToken ct);
    Task SetLastErrorAsync(Guid id, string code, CancellationToken ct);
}

public sealed class ChannelSettingsService(
    IChannelSettingsStore store, IChannelAccountVerifier verifier, IChannelWebhookRegistrar webhooks)
{
    private const string Telegram = "telegram";
    private const string Instagram = "instagram";

    public static readonly string[] Types = ["telegram", "instagram", "facebook", "whatsapp", "viber", "widget"];

    public async Task<IReadOnlyList<ChannelDto>> ListAsync(CancellationToken ct) =>
        (await store.ListAsync(ct)).Select(ToDto).ToList();

    public async Task<Result<ChannelDto>> UpsertAsync(Guid id, UpsertChannelRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Name) || req.Name.Length > 200) return Error.Validation("invalid_name", "Name is required (max 200).");
        if (req.SettingsJson is not null && !IsJsonObject(req.SettingsJson))
            return Error.Validation("invalid_settings", "settingsJson must be a JSON object.");
        if (req.SettingsJson is not null && !AssistantButtonsValid(req.SettingsJson)) // §23.10: assistant.buttons - bool або відсутнє
            return Error.Validation("invalid_settings", "settingsJson.assistant.buttons must be a boolean.");
        if (req.SettingsJson is not null && !AssistantBookingFlowValid(req.SettingsJson)) // §28.2: assistant.bookingFlow - bool або відсутнє
            return Error.Validation("invalid_settings", "settingsJson.assistant.bookingFlow must be a boolean.");
        var existing = await store.GetAsync(id, ct);
        if (existing is null && (req.Type is null || !Types.Contains(req.Type)))
            return Error.Validation("invalid_type", "type is required to create a channel.");
        if (existing is not null && req.Type is not null && req.Type != existing.Type)
            return Error.Validation("type_immutable", "Channel type cannot be changed.");
        if (req.Token is { Length: > 512 } || req.WebhookSecret is { Length: > 512 }
            || req.AppSecret is { Length: > 512 } || req.VerifyToken is { Length: > 512 })
            return Error.Validation("invalid_secret", "Secret is too long.");
        if (req.LocationId is { } loc && !await store.LocationExistsAsync(loc, ct))
            return Error.NotFound("location_not_found", "Location not found.");

        var type = existing?.Type ?? req.Type!;
        var caps = ChannelCapabilities.For(type);
        // §36.3: спільний Meta-webhook підписується секретами платформи, а не каналу.
        if (caps.Routing == "meta_shared"
            && (!string.IsNullOrEmpty(req.AppSecret) || !string.IsNullOrEmpty(req.VerifyToken) || !string.IsNullOrEmpty(req.WebhookSecret)))
            return Error.Validation("secret_not_applicable", "This channel only needs an access token.");

        // Telegram: секрет webhook задає лише сервер. Порожній рядок = «не передано», щоб не стерти збережений.
        if (type == Telegram)
        {
            if (!string.IsNullOrEmpty(req.WebhookSecret))
                return Error.Validation("secret_not_applicable", "The webhook secret is generated by the server.");
            req = req with { WebhookSecret = null };
        }

        ChannelAccount? account = null;
        if (req.Token is not null && caps.Connectable)
        {
            var verified = string.IsNullOrWhiteSpace(req.Token) ? ChannelVerifyResult.TokenInvalid : await verifier.VerifyAsync(type, req.Token, ct);
            if (verified.Status == ChannelVerifyStatus.TokenInvalid)
                return Error.Validation("token_invalid", "The provider rejected the token.");
            if (verified.Status != ChannelVerifyStatus.Ok || verified.Account is null)
                return Error.BadGateway("provider_unavailable", "The provider is unavailable.");
            account = verified.Account;
            if (!string.IsNullOrEmpty(req.ExternalAccountId) && !string.Equals(req.ExternalAccountId, account.Id, StringComparison.Ordinal))
                return Error.Validation("external_account_mismatch", "The token belongs to a different account.");
            var bound = existing?.ExternalAccountId ?? existing?.PreviousExternalAccountId;
            if (bound is not null && !string.Equals(bound, account.Id, StringComparison.Ordinal) && await store.HasConversationsAsync(id, ct))
                return Error.Conflict("external_account_change_forbidden", "The channel has conversations of another account. Create a new channel.");
        }

        // Telegram: секрет webhook генерує сервер (32 байти base64url), салон його не бачить. Інший (або ще невідомий) бот - новий секрет.
        if (type == Telegram && account is not null
            && (existing?.HasWebhookSecret != true || (existing.ExternalAccountId ?? existing.PreviousExternalAccountId) != account.Id))
            req = req with { WebhookSecret = NewWebhookSecret() };

        ChannelRecord? saved;
        try { saved = await store.UpsertAsync(id, req, account, ct); }
        catch (ExternalAccountInUseException)
        {
            return Error.Conflict("external_account_in_use", "This account is already connected to another channel.");
        }
        // Не розкриваємо, чи id належить іншому tenant: однакова відповідь 409 для будь-якої колізії PK.
        if (saved is null) return Error.Conflict("channel_id_conflict", "Channel id is already in use.");

        // Після коміту, best-effort: відповідь PUT від результату не залежить.
        if (req.Token is not null && await SubscribeAsync(type, id, ct) is { } failure)
        {
            await store.SetLastErrorAsync(id, failure, ct);
            saved = await store.GetAsync(id, ct) ?? saved;
        }
        return ToDto(saved);
    }

    /// <summary>Доставка подій провайдера (Telegram setWebhook, Instagram subscribed_apps). Повертає код last_error або null.</summary>
    private async Task<string?> SubscribeAsync(string type, Guid id, CancellationToken ct) => type switch
    {
        Telegram => await webhooks.RegisterTelegramAsync(id, ct) == false ? ChannelLastErrors.TelegramSetWebhookFailed : null,
        Instagram => await webhooks.SubscribeInstagramAsync(id, ct) == false ? ChannelLastErrors.InstagramSubscribeFailed : null,
        _ => null,
    };

    public async Task<Result<bool>> DisconnectAsync(Guid id, CancellationToken ct)
    {
        if (await store.DisconnectAsync(id, ct)) return true;
        return Error.NotFound("channel_not_found", "Channel not found.");
    }

    private static string NewWebhookSecret() =>
        Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    /// <summary><c>assistant.buttons</c> (TASK-752, §23.2): true | false | відсутнє; будь-який інший тип (рядок, число, null, об'єкт) - помилка.</summary>
    private static bool AssistantButtonsValid(string json)
    {
        using var d = System.Text.Json.JsonDocument.Parse(json);
        if (!d.RootElement.TryGetProperty("assistant", out var assistant) || assistant.ValueKind != System.Text.Json.JsonValueKind.Object) return true;
        return !assistant.TryGetProperty("buttons", out var buttons)
            || buttons.ValueKind is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False;
    }

    /// <summary><c>assistant.bookingFlow</c> (ADR-020, §28.2): true | false | відсутнє; будь-який інший тип - помилка.</summary>
    private static bool AssistantBookingFlowValid(string json)
    {
        using var d = System.Text.Json.JsonDocument.Parse(json);
        if (!d.RootElement.TryGetProperty("assistant", out var assistant) || assistant.ValueKind != System.Text.Json.JsonValueKind.Object) return true;
        return !assistant.TryGetProperty("bookingFlow", out var flow)
            || flow.ValueKind is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False;
    }

    private static bool IsJsonObject(string json)
    {
        try { using var d = System.Text.Json.JsonDocument.Parse(json); return d.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object; }
        catch (System.Text.Json.JsonException) { return false; }
    }

    private static ChannelDto ToDto(ChannelRecord r)
    {
        var caps = ChannelCapabilities.For(r.Type);
        return new ChannelDto(
            r.Id, r.Type, r.Name, r.LocationId, r.IsActive,
            string.IsNullOrEmpty(r.Last4) ? string.Empty : "********" + r.Last4,
            r.HasWebhookSecret, r.SettingsJson,
            caps.Routing == "meta_shared" ? "/api/beauty/webhooks/meta" : $"/api/beauty/webhooks/{r.Type}/{r.Id}",
            r.HasAppSecret, r.HasVerifyToken, caps, r.ExternalAccountId, r.ExternalAccountLabel, r.ExternalAccountVerifiedAt,
            r.LastInboundAt, r.LastError, r.LastErrorAt);
    }
}
