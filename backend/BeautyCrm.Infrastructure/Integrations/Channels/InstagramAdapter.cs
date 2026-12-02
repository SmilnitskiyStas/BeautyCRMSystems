using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace BeautyCrm.Infrastructure.Integrations.Channels;

/// <summary>
/// Instagram Direct via Meta Graph API. Signature: X-Hub-Signature-256 = sha256=HMAC(appSecret, body).
/// appSecret (підпис POST) і verifyToken (GET handshake) — РІЗНІ значення й не підміняють одне одного.
/// </summary>
public sealed class InstagramAdapter(
    HttpClient http, IChannelCredentialsProvider creds, string graphApiVersion = MetaPlatformOptions.DefaultGraphApiVersion)
    : IChannelAdapter, IMetaEntryParser
{
    public const string SignatureHeader = "X-Hub-Signature-256";
    /// <summary>Instagram API with Instagram Login: хост graph.instagram.com (Instagram User access token).</summary>
    public const string GraphHost = "https://graph.instagram.com";
    public static string SendUrl(string version) => $"{GraphHost}/{version}/me/messages";
    /// <summary>Meta standard messaging window.</summary>
    public static readonly TimeSpan MessagingWindow = TimeSpan.FromHours(24);

    public string Channel => ChannelIds.Instagram;

    public bool VerifySignature(WebhookRequest req, string body)
    {
        var secret = creds.Get(Channel)?.AppSecret;
        var header = req.Header(SignatureHeader);
        if (string.IsNullOrEmpty(secret) || string.IsNullOrEmpty(header)
            || !header.StartsWith("sha256=", StringComparison.OrdinalIgnoreCase))
            return false;
        return Crypto.FixedTimeEquals(Crypto.HmacSha256Hex(secret, body), header[7..].ToLowerInvariant());
    }

    /// <summary>GET handshake (hub.mode=subscribe, hub.verify_token, hub.challenge). Returns challenge or null.</summary>
    public string? VerifyChallenge(WebhookRequest req)
    {
        var q = req.Query;
        var verifyToken = creds.Get(Channel)?.VerifyToken;
        if (q is null || string.IsNullOrEmpty(verifyToken)) return null;
        return q.GetValueOrDefault("hub.mode") == "subscribe"
            && q.TryGetValue("hub.verify_token", out var t) && !string.IsNullOrEmpty(t) && Crypto.FixedTimeEquals(verifyToken, t)
            ? q.GetValueOrDefault("hub.challenge") : null;
    }

    /// <summary>Застарілий URL на канал: структура та сама, але без ключа маршрутизації (recipient не звіряється).</summary>
    public Task<IReadOnlyList<InboundMessage>> ParseInboundAsync(string body)
    {
        using var doc = JsonDocument.Parse(body);
        IReadOnlyList<JsonElement> entries = doc.RootElement.TryGetProperty("entry", out var e) && e.ValueKind == JsonValueKind.Array
            ? e.EnumerateArray().ToList() : [];
        return Task.FromResult(InstagramMetaParser.Parse(entries, routingKey: null));
    }

    public IReadOnlyList<InboundMessage> ParseEntries(string type, string routingKey, IReadOnlyList<JsonElement> entries) =>
        type == ChannelIds.Instagram ? InstagramMetaParser.Parse(entries, routingKey) : [];

    public async Task<ChannelSendReceipt> SendAsync(OutboundMessage msg, CancellationToken ct)
    {
        var token = creds.Get(Channel)?.Token
            ?? throw new PermanentChannelException("Instagram token is not configured", ChannelSendCodes.TokenMissing);
        if (msg.LastInboundAt is null || DateTimeOffset.UtcNow - msg.LastInboundAt > MessagingWindow)
            throw new PermanentChannelException("Meta 24h messaging window is closed", ChannelSendCodes.ReplyWindowClosed);
        using var req = new HttpRequestMessage(HttpMethod.Post, SendUrl(graphApiVersion))
        {
            Content = JsonContent.Create(new
            {
                recipient = new { id = msg.ExternalConversationId },
                message = new { text = msg.Text },
            })
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var body = await HttpSend.PostForBodyAsync(http, req, "Instagram send", ct, metaCodes: true);
        return new ChannelSendReceipt(ReadMessageId(body)); // Actions ігноруються (SupportsActions=false)
    }

    private static string? ReadMessageId(string? body)
    {
        if (string.IsNullOrEmpty(body)) return null;
        try
        {
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("message_id", out var id)
                && id.ValueKind == JsonValueKind.String ? id.GetString() : null;
        }
        catch (JsonException) { return null; }
    }
}

/// <summary>Розбір entry[] Meta конкретного типу в нейтральні повідомлення (§36.4 п. 7). Адаптер реалізує, якщо тип підтримано.</summary>
public interface IMetaEntryParser
{
    /// <param name="routingKey">Ключ групи (entry.id); події з іншим recipient.id відкидаються.</param>
    IReadOnlyList<InboundMessage> ParseEntries(string type, string routingKey, IReadOnlyList<JsonElement> entries);
}

/// <summary>
/// Instagram: entry[].messaging[] {sender.id, recipient.id, timestamp (мс), message {mid, text, is_echo, is_self, is_deleted}}.
/// Події без тексту (вкладення, реакції, read) поки пропускаються; is_echo/is_self - власні повідомлення салону.
/// Подія неочікуваної форми пропускається, а не валить пакет (інакше Meta повторювала б його 36 годин).
/// </summary>
public static class InstagramMetaParser
{
    private const int MaxMidLength = 256, MaxIdLength = 128;

    public static IReadOnlyList<InboundMessage> Parse(IReadOnlyList<JsonElement> entries, string? routingKey)
    {
        var result = new List<InboundMessage>();
        foreach (var entry in entries)
        {
            if (entry.ValueKind != JsonValueKind.Object || !entry.TryGetProperty("messaging", out var events)
                || events.ValueKind != JsonValueKind.Array) continue;
            foreach (var ev in events.EnumerateArray())
            {
                if (ev.ValueKind != JsonValueKind.Object || !ev.TryGetProperty("message", out var m) || m.ValueKind != JsonValueKind.Object) continue;
                if (Flag(m, "is_echo") || Flag(m, "is_self") || Flag(m, "is_deleted")) continue;
                var sender = Id(ev, "sender");
                if (sender is null || (routingKey is not null && (Id(ev, "recipient") != routingKey || sender == routingKey))) continue;
                var mid = Str(m, "mid");
                var text = Str(m, "text");
                if (mid is null or "" || mid.Length > MaxMidLength || text is null) continue;
                // PostgreSQL не приймає U+0000 у text.
                result.Add(new InboundMessage(ChannelIds.Instagram, mid, sender, sender, null, text.Replace("\0", ""), Timestamp(ev)));
            }
        }
        return result;
    }

    private static bool Flag(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static string? Id(JsonElement ev, string name) =>
        ev.TryGetProperty(name, out var o) && o.ValueKind == JsonValueKind.Object && Str(o, "id") is { Length: > 0 and <= MaxIdLength } id ? id : null;

    /// <summary>Час провайдера визначає 24-год вікно, тому майбутнє обмежується поточним часом.</summary>
    private static DateTimeOffset Timestamp(JsonElement ev)
    {
        var now = DateTimeOffset.UtcNow;
        if (!ev.TryGetProperty("timestamp", out var t) || t.ValueKind != JsonValueKind.Number || !t.TryGetInt64(out var ms)
            || ms <= 0 || ms > now.ToUnixTimeMilliseconds()) return now;
        return DateTimeOffset.FromUnixTimeMilliseconds(ms);
    }
}
