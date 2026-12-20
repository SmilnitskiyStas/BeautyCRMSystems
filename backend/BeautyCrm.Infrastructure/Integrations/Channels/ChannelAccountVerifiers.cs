using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Infrastructure.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace BeautyCrm.Infrastructure.Integrations.Channels;

/// <summary>HttpClient викликів підключення каналу. Без IHttpClientFactory: URL Telegram містить токен і не логується.</summary>
public sealed record ChannelProviderHttp(HttpClient Client);

/// <summary>
/// whoami (ADR-029 §2.3): Telegram getMe -> result.id; Instagram GET /me?fields=user_id,username -> user_id.
/// Тайм-аут 5 с. Токен і тіло відповіді не логуються й не повертаються.
/// </summary>
public sealed class HttpChannelAccountVerifier(ChannelProviderHttp http, MetaPlatformOptions meta) : IChannelAccountVerifier
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    // Токен іде в шлях URL (Telegram) або заголовок: лише безпечний набір символів.
    private static readonly Regex TelegramToken = new(@"^\d{1,20}:[A-Za-z0-9_-]{1,100}\z", RegexOptions.CultureInvariant);
    private static readonly Regex BearerToken = new(@"^[A-Za-z0-9._~+/=|-]{1,512}\z", RegexOptions.CultureInvariant);
    private static readonly Regex AccountId = new(@"^[0-9A-Za-z_.:-]{1,128}\z", RegexOptions.CultureInvariant);

    public async Task<ChannelVerifyResult> VerifyAsync(string type, string token, CancellationToken ct)
    {
        HttpRequestMessage req;
        if (type == ChannelIds.Telegram)
        {
            if (!TelegramToken.IsMatch(token)) return ChannelVerifyResult.TokenInvalid;
            req = new(HttpMethod.Get, $"https://api.telegram.org/bot{token}/getMe");
        }
        else if (type == ChannelIds.Instagram)
        {
            if (!BearerToken.IsMatch(token)) return ChannelVerifyResult.TokenInvalid;
            req = new(HttpMethod.Get, $"{InstagramAdapter.GraphHost}/{meta.GraphApiVersion}/me?fields=user_id,username");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        else return ChannelVerifyResult.Unavailable; // connectable без верифікатора - помилка коду, не токена

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(Timeout);
        try
        {
            using (req)
            using (var res = await http.Client.SendAsync(req, cts.Token))
            {
                var status = (int)res.StatusCode;
                if (res.StatusCode == HttpStatusCode.TooManyRequests || status >= 500) return ChannelVerifyResult.Unavailable;
                var body = await res.Content.ReadAsStringAsync(cts.Token);
                if (!res.IsSuccessStatusCode) return IsMetaThrottle(body) ? ChannelVerifyResult.Unavailable : ChannelVerifyResult.TokenInvalid;
                return Parse(type, body) is { } account ? ChannelVerifyResult.Ok(account) : ChannelVerifyResult.Unavailable;
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            return ChannelVerifyResult.Unavailable;
        }
    }

    private static ChannelAccount? Parse(string type, string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;
            string? id, username;
            if (type == ChannelIds.Telegram)
            {
                if (!root.TryGetProperty("result", out var r) || r.ValueKind != JsonValueKind.Object) return null;
                (id, username) = (Scalar(r, "id"), Scalar(r, "username"));
            }
            else
            {
                // Документація Meta показує {"data":[{...}]}; плоска форма теж приймається.
                if (root.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Array && d.GetArrayLength() == 1) root = d[0];
                if (root.ValueKind != JsonValueKind.Object) return null;
                (id, username) = (Scalar(root, "user_id"), Scalar(root, "username"));
            }
            if (id is null || !AccountId.IsMatch(id)) return null;
            var label = string.IsNullOrWhiteSpace(username) ? null : "@" + new string(username.Where(c => !char.IsControl(c)).Take(99).ToArray());
            return new ChannelAccount(id, label);
        }
        catch (JsonException) { return null; }
    }

    private static string? Scalar(JsonElement e, string name) => !e.TryGetProperty(name, out var v) ? null : v.ValueKind switch
    {
        JsonValueKind.String => v.GetString(),
        JsonValueKind.Number => v.GetRawText(),
        _ => null,
    };

    /// <summary>Meta віддає ліміти й тимчасові збої і з HTTP 400: це не «поганий токен».</summary>
    internal static bool IsMetaThrottle(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("error", out var e)
                || e.ValueKind != JsonValueKind.Object) return false;
            if (e.TryGetProperty("is_transient", out var t) && t.ValueKind == JsonValueKind.True) return true;
            return e.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.Number && c.TryGetInt32(out var n) && n is 1 or 2 or 4 or 17 or 613;
        }
        catch (JsonException) { return false; }
    }
}

/// <summary>Лише Development (Channels:UseMocks=true): токен "mock:{type}:{id}" дає акаунт {id}.</summary>
public sealed class MockChannelAccountVerifier : IChannelAccountVerifier
{
    private static readonly Regex Token = new(@"^mock:(?<type>[a-z]+):(?<id>[0-9A-Za-z_.-]{1,128})\z", RegexOptions.CultureInvariant);

    public Task<ChannelVerifyResult> VerifyAsync(string type, string token, CancellationToken ct)
    {
        var m = Token.Match(token);
        return Task.FromResult(m.Success && m.Groups["type"].Value == type
            ? ChannelVerifyResult.Ok(new ChannelAccount(m.Groups["id"].Value, "@mock_" + type))
            : ChannelVerifyResult.TokenInvalid);
    }
}

public sealed class NoopChannelWebhookRegistrar : IChannelWebhookRegistrar
{
    public Task<bool?> RegisterTelegramAsync(Guid channelId, CancellationToken ct) => Task.FromResult<bool?>(null);
    public Task<bool?> SubscribeInstagramAsync(Guid channelId, CancellationToken ct) => Task.FromResult<bool?>(null);
}

/// <summary>
/// Після збереження токена (§36.3): Telegram setWebhook(url, secret_token), лише якщо задано Channels:Telegram:WebhookBaseUrl;
/// Instagram POST /me/subscribed_apps?subscribed_fields=messages (без цього Meta не надсилає події акаунта).
/// </summary>
public sealed class HttpChannelWebhookRegistrar(
    BeautyDbContext db, ISecretProtector secrets, ChannelProviderHttp http, IConfiguration config, MetaPlatformOptions meta,
    ILogger<HttpChannelWebhookRegistrar> log)
    : IChannelWebhookRegistrar
{
    public async Task<bool?> SubscribeInstagramAsync(Guid channelId, CancellationToken ct)
    {
        try
        {
            var encrypted = await db.Channels.AsNoTracking().Where(c => c.Id == channelId && c.Type == ChannelType.Instagram)
                .Select(c => c.CredentialsEncrypted).FirstOrDefaultAsync(ct);
            var token = ChannelSecrets.Read(secrets, encrypted).Token;
            if (string.IsNullOrEmpty(token)) return false;
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(HttpChannelAccountVerifier.Timeout);
            using var req = new HttpRequestMessage(HttpMethod.Post,
                $"{InstagramAdapter.GraphHost}/{meta.GraphApiVersion}/me/subscribed_apps?subscribed_fields=messages");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = await http.Client.SendAsync(req, cts.Token);
            if (res.IsSuccessStatusCode && Succeeded(await res.Content.ReadAsStringAsync(cts.Token))) return true;
            log.LogWarning("instagram_subscribe_failed channel={ChannelId} status={Status}", channelId, (int)res.StatusCode);
            return false;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            log.LogWarning("instagram_subscribe_failed channel={ChannelId} error={ErrorType}", channelId, ex.GetType().Name);
            return false;
        }
    }

    /// <summary>Відповідь Graph API: {"success": true}.</summary>
    private static bool Succeeded(string body)
    {
        using var doc = JsonDocument.Parse(body);
        return doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("success", out var s)
            && s.ValueKind == JsonValueKind.True;
    }

    public async Task<bool?> RegisterTelegramAsync(Guid channelId, CancellationToken ct)
    {
        var baseUrl = config["Channels:Telegram:WebhookBaseUrl"]?.Trim().TrimEnd('/');
        if (string.IsNullOrEmpty(baseUrl)) return null;
        try
        {
            var encrypted = await db.Channels.AsNoTracking().Where(c => c.Id == channelId && c.Type == ChannelType.Telegram)
                .Select(c => c.CredentialsEncrypted).FirstOrDefaultAsync(ct);
            var s = ChannelSecrets.Read(secrets, encrypted);
            if (!baseUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                || string.IsNullOrEmpty(s.Token) || string.IsNullOrEmpty(s.WebhookSecret)) return false;
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(HttpChannelAccountVerifier.Timeout);
            using var res = await http.Client.PostAsync($"https://api.telegram.org/bot{s.Token}/setWebhook",
                JsonContent.Create(new { url = $"{baseUrl}/api/beauty/webhooks/telegram/{channelId}", secret_token = s.WebhookSecret }), cts.Token);
            if (res.IsSuccessStatusCode) return true;
            log.LogWarning("telegram_set_webhook_failed channel={ChannelId} status={Status}", channelId, (int)res.StatusCode);
            return false;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // Лише тип: повідомлення винятку може містити URL з токеном.
            log.LogWarning("telegram_set_webhook_failed channel={ChannelId} error={ErrorType}", channelId, ex.GetType().Name);
            return false;
        }
    }
}
