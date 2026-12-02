using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BeautyCrm.Infrastructure.AI.Beauty;
using BeautyCrm.Infrastructure.Data.Tenancy;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace BeautyCrm.Infrastructure.Integrations.Channels;

/// <summary>Платформні налаштування Meta (§36.5). Секрети лише з env / secret store; клас не друкує їх.</summary>
public sealed class MetaPlatformOptions
{
    public const string DefaultGraphApiVersion = "v21.0";

    public string? AppSecret { get; init; }
    public string? AppSecretPrevious { get; init; }
    public string? VerifyToken { get; init; }
    public string GraphApiVersion { get; init; } = DefaultGraphApiVersion;
    public bool AllowLegacyPerChannelWebhook { get; init; }

    public static MetaPlatformOptions Read(IConfiguration config)
    {
        var version = config["Channels:Meta:GraphApiVersion"];
        if (string.IsNullOrWhiteSpace(version)) version = DefaultGraphApiVersion;
        else if (!Regex.IsMatch(version, @"^v\d{1,3}\.\d{1,2}\z"))
            throw new InvalidOperationException("Channels:Meta:GraphApiVersion must look like v21.0.");
        return new MetaPlatformOptions
        {
            AppSecret = NullIfEmpty(config["Channels:Meta:AppSecret"]),
            AppSecretPrevious = NullIfEmpty(config["Channels:Meta:AppSecretPrevious"]),
            VerifyToken = NullIfEmpty(config["Channels:Meta:VerifyToken"]),
            GraphApiVersion = version,
            AllowLegacyPerChannelWebhook = bool.TryParse(config["Channels:Meta:AllowLegacyPerChannelWebhook"], out var legacy) && legacy,
        };
    }

    private static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
}

public enum MetaWebhookOutcome { Accepted, Disabled, InvalidSignature, BadPayload, TemporaryFailure }

public sealed record MetaWebhookResult(MetaWebhookOutcome Outcome, int Accepted = 0);

/// <summary>
/// §36.4: підпис -> конверт -> групи за (type, entry.id) -> канал (channel_external_lookup) -> окремий DI scope з
/// tenant каналу -> InboundIngestCore. Tenant ніколи не береться з payload.
/// </summary>
public sealed class MetaWebhookService(
    MetaPlatformOptions options, ChannelDirectory directory, IServiceScopeFactory scopes, ILogger<MetaWebhookService> log)
{
    public const string SignatureHeader = "X-Hub-Signature-256";

    private static readonly Regex ChallengePattern = new(@"^[A-Za-z0-9_-]{1,128}\z", RegexOptions.CultureInvariant);
    private static readonly Regex RoutingKeyPattern = new(@"^[0-9A-Za-z_.:-]{1,128}\z", RegexOptions.CultureInvariant);
    private static int _disabledLogged;

    public bool VerifyHandshake(string? mode, string? verifyToken, string? challenge) =>
        mode == "subscribe" && options.VerifyToken is { } expected && !string.IsNullOrEmpty(verifyToken)
        && Crypto.FixedTimeEquals(expected, verifyToken)
        && challenge is not null && ChallengePattern.IsMatch(challenge);

    /// <summary>HMAC-SHA256 над сирими байтами тіла поточним або попереднім (ротація) секретом застосунку.</summary>
    public static bool VerifySignature(byte[] body, string? header, params string?[] secrets)
    {
        if (header is null || header.Length != 7 + 64 || !header.StartsWith("sha256=", StringComparison.Ordinal)) return false;
        var got = Encoding.UTF8.GetBytes(header[7..].ToLowerInvariant());
        var valid = false;
        foreach (var secret in secrets)
        {
            if (string.IsNullOrEmpty(secret)) continue;
            var expected = Encoding.UTF8.GetBytes(Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body)).ToLowerInvariant());
            valid |= CryptographicOperations.FixedTimeEquals(expected, got);
        }
        return valid;
    }

    public async Task<MetaWebhookResult> HandleAsync(byte[] body, string? signature, CancellationToken ct)
    {
        if (options.AppSecret is null)
        {
            if (Interlocked.Exchange(ref _disabledLogged, 1) == 0)
                log.LogError("meta_webhook_disabled: Channels:Meta:AppSecret is not configured");
            return new(MetaWebhookOutcome.Disabled);
        }
        if (!VerifySignature(body, signature, options.AppSecret, options.AppSecretPrevious))
            return new(MetaWebhookOutcome.InvalidSignature); // нічого не розбираємо й не читаємо

        JsonDocument doc;
        try { doc = JsonDocument.Parse(body); }
        catch (JsonException) { return new(MetaWebhookOutcome.BadPayload); }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return new(MetaWebhookOutcome.BadPayload);
            var type = (root.TryGetProperty("object", out var o) && o.ValueKind == JsonValueKind.String ? o.GetString() : null) switch
            {
                "instagram" => "instagram",
                "page" => "facebook",
                "whatsapp_business_account" => "whatsapp",
                _ => null,
            };
            if (type is null || !root.TryGetProperty("entry", out var entries) || entries.ValueKind != JsonValueKind.Array)
                return new(MetaWebhookOutcome.Accepted);
            if (type != "instagram") // етапи 1-2: лише Instagram
            {
                log.LogInformation("meta_webhook_type_not_supported type={Type} count={Count}", type, entries.GetArrayLength());
                return new(MetaWebhookOutcome.Accepted);
            }

            var groups = new Dictionary<string, List<JsonElement>>(StringComparer.Ordinal);
            foreach (var entry in entries.EnumerateArray())
            {
                if (RoutingKey(entry) is not { } key) continue;
                if (!groups.TryGetValue(key, out var list)) groups[key] = list = [];
                list.Add(entry);
            }

            var accepted = 0;
            var failed = false;
            foreach (var (key, list) in groups)
            {
                try { accepted += await IngestGroupAsync(type, key, list, ct); }
                // Помилки ізоляції tenant не маскуються під тимчасові: вони мають бути помітні (500 + Error).
                catch (Exception ex) when (ex is not TenantMismatchException and not TenantScopeMissingException && !ct.IsCancellationRequested)
                {
                    failed = true;
                    log.LogWarning("meta_webhook_group_failed type={Type} key_hash={KeyHash} error={ErrorType}", type, Hash(key), ex.GetType().Name);
                }
            }
            return new(failed ? MetaWebhookOutcome.TemporaryFailure : MetaWebhookOutcome.Accepted, accepted);
        }
    }

    private async Task<int> IngestGroupAsync(string type, string key, IReadOnlyList<JsonElement> entries, CancellationToken ct)
    {
        var channel = await directory.ResolveByExternalAsync(type, key, ct);
        if (channel is null)
        {
            log.LogInformation("meta_webhook_unknown_account type={Type} key_hash={KeyHash}", type, Hash(key));
            return 0;
        }

        // Новий scope на групу: app.tenant_id сесійний для з'єднання, тож різні tenant не діляться DbContext.
        await using var scope = scopes.CreateAsyncScope();
        var services = scope.ServiceProvider;
        services.GetRequiredService<TenantContext>().SetTenant(channel.TenantId);
        using var _ = services.GetRequiredService<ChannelRequestContext>().Begin(channel);
        if (services.GetRequiredService<ChannelRegistry>().Find(channel.Type) is not IMetaEntryParser parser) return 0;
        var parsed = parser.ParseEntries(type, key, entries);
        if (parsed.Count == 0) return 0;
        return (await services.GetRequiredService<InboundIngestCore>().IngestAsync(parsed, ct)).Count;
    }

    private static string? RoutingKey(JsonElement entry)
    {
        if (entry.ValueKind != JsonValueKind.Object || !entry.TryGetProperty("id", out var id)) return null;
        var key = id.ValueKind switch
        {
            JsonValueKind.String => id.GetString(),
            JsonValueKind.Number => id.GetRawText(),
            _ => null,
        };
        return key is not null && RoutingKeyPattern.IsMatch(key) ? key : null;
    }

    private static string Hash(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)))[..8].ToLowerInvariant();
}
