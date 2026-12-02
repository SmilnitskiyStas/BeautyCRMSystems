using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Tests.Auth;
using BeautyCrm.Tests.Regression;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using static BeautyCrm.Tests.Auth.AuthApiFixture;

namespace BeautyCrm.Tests.Security;

/// <summary>
/// TASK-689: M5 (Instagram appSecret != verifyToken, ADR-029: лише за legacy-прапорцем), L3 (ключ дедуплікації включає channelId), L4 (PUT /channels/{id}: колізія id -> 409).
/// Повний HTTP-конвеєр із реальними адаптерами (mock-адаптерів у Production немає) на PostgreSQL з роллю без BYPASSRLS.
/// </summary>
public sealed class ChannelSecurityTests : IClassFixture<AuthApiFixture>, IDisposable
{
    private readonly AuthApiFixture _fx;
    private readonly RegressionHarness _h;
    private readonly WebApplicationFactory<Program>? _factory;
    private readonly HttpClient _client = null!;

    public ChannelSecurityTests(AuthApiFixture fx)
    {
        _fx = fx;
        _h = new RegressionHarness(fx);
        if (fx.SkipReason is not null) return;
        _factory = fx.Factory!.WithWebHostBuilder(b =>
            b.UseSetting("Channels:EncryptionKey", Convert.ToBase64String(Enumerable.Range(20, 32).Select(i => (byte)i).ToArray())));
        _client = _factory.CreateClient();
    }

    public void Dispose() => _factory?.Dispose();

    private void NeedDb() => Skip.If(_fx.SkipReason is not null, _fx.SkipReason);

    private Task<HttpResponseMessage> Put(string token, Guid id, object body) =>
        _fx.Send(HttpMethod.Put, $"/api/beauty/channels/{id}", body, token, client: _client);

    private static string Hmac(string secret, string body) =>
        "sha256=" + Convert.ToHexString(new HMACSHA256(Encoding.UTF8.GetBytes(secret)).ComputeHash(Encoding.UTF8.GetBytes(body))).ToLowerInvariant();

    private static string IgBody(string mid) =>
        $$$"""{"entry":[{"messaging":[{"sender":{"id":"u1"},"recipient":{"id":"p"},"timestamp":1700000000000,"message":{"mid":"{{{mid}}}","text":"Hi"}}]}]}""";

    private Task<HttpResponseMessage> PostWebhook(string channel, Guid id, string body, params (string Name, string Value)[] headers)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, $"/api/beauty/webhooks/{channel}/{id}")
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json"),
        };
        foreach (var (n, v) in headers) req.Headers.Add(n, v);
        return _client.SendAsync(req);
    }

    private Task<HttpResponseMessage> Handshake(Guid id, string verifyToken, string challenge = "chal-123") =>
        _client.GetAsync($"/api/beauty/webhooks/instagram/{id}?hub.mode=subscribe&hub.verify_token={Uri.EscapeDataString(verifyToken)}&hub.challenge={challenge}");

    private async Task<int> MessageCountAsync(Guid tenantId)
    {
        await using var ctx = _fx.Db.CreateContext(tenantId);
        return await ctx.Messages.CountAsync();
    }

    // ---------- M5 / ADR-029 §2.5-2.6 ----------

    /// <summary>Секрети каналу, збережені до ADR-029 (PUT їх для Meta-каналів більше не приймає).</summary>
    private Task<string> SecretAsync(Guid tenantId, Guid channelId) =>
        Channels.StoredChannelSecrets.WebhookSecretAsync(_factory!.Services, _fx.Db, tenantId, channelId);

    private async Task SeedLegacySecretsAsync(Guid tenantId, Guid channelId, string? appSecret, string? verifyToken)
    {
        var protector = _factory!.Services.GetRequiredService<ISecretProtector>();
        await using var ctx = _fx.Db.CreateContext(tenantId);
        var channel = await ctx.Channels.SingleAsync(x => x.Id == channelId);
        channel.CredentialsEncrypted = ChannelSecrets.Write(protector,
            new ChannelSecretSet("IGTOKEN-ABCD", "legacy-webhook-secret", appSecret, verifyToken));
        await ctx.SaveChangesAsync();
    }

    [SkippableFact]
    public async Task meta_channel_rejects_per_channel_secrets()
    {
        NeedDb();
        var s = await _h.CreateSalonAsync();
        var put = await Put(s.OwnerToken, Guid.NewGuid(), new { type = "instagram", name = "ig", isActive = true, token = "IGTOKEN-ABCD", appSecret = "x1" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, put.StatusCode);
        Assert.Equal("secret_not_applicable", await RegressionHarness.CodeAsync(put));
    }

    [SkippableFact]
    public async Task legacy_instagram_url_is_404_by_default_and_keeps_secret_separation_behind_the_flag()
    {
        NeedDb();
        var s = await _h.CreateSalonAsync();
        var id = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK, (await Put(s.OwnerToken, id, new { type = "instagram", name = "ig", isActive = true, token = "IGTOKEN-ABCD" })).StatusCode);
        await SeedLegacySecretsAsync(s.Tenant.TenantId, id, "app-secret-xyz-1", "verify-token-xyz-2");

        var body = IgBody("m-ok");
        var signed = ("X-Hub-Signature-256", Hmac("app-secret-xyz-1", body));
        var off = await PostWebhook("instagram", id, body, signed);
        Assert.Equal(HttpStatusCode.NotFound, off.StatusCode);
        Assert.Equal("channel_not_found", await RegressionHarness.CodeAsync(off));
        Assert.Equal(HttpStatusCode.NotFound, (await Handshake(id, "verify-token-xyz-2")).StatusCode);

        using var legacy = _factory!.WithWebHostBuilder(b => b.UseSetting("Channels:Meta:AllowLegacyPerChannelWebhook", "true"));
        using var client = legacy.CreateClient();
        var req = new HttpRequestMessage(HttpMethod.Post, $"/api/beauty/webhooks/instagram/{id}")
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json"),
        };
        req.Headers.Add(signed.Item1, signed.Item2);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(req)).StatusCode);
        foreach (var wrong in new[] { "legacy-webhook-secret", "verify-token-xyz-2", "IGTOKEN-ABCD" })
        {
            var denied = new HttpRequestMessage(HttpMethod.Post, $"/api/beauty/webhooks/instagram/{id}")
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            };
            denied.Headers.Add("X-Hub-Signature-256", Hmac(wrong, body));
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.SendAsync(denied)).StatusCode);
        }
        Assert.Equal(1, await MessageCountAsync(s.Tenant.TenantId));

        string Url(string token) => $"/api/beauty/webhooks/instagram/{id}?hub.mode=subscribe&hub.verify_token={token}&hub.challenge=chal-123";
        Assert.Equal("chal-123", await (await client.GetAsync(Url("verify-token-xyz-2"))).Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(Url("app-secret-xyz-1"))).StatusCode);
    }

    // ---------- L3 ----------

    private const string TgBody = """{"update_id":1,"message":{"message_id":7,"from":{"id":42,"first_name":"Ann"},"chat":{"id":42},"date":1700000000,"text":"Hello"}}""";

    [SkippableFact]
    public async Task telegram_dedup_key_includes_channel_id_so_two_bots_of_one_tenant_do_not_collide()
    {
        NeedDb();
        var s = await _h.CreateSalonAsync();
        var (a, b) = (Guid.NewGuid(), Guid.NewGuid());
        foreach (var id in new[] { a, b })
            Assert.Equal(HttpStatusCode.OK, (await Put(s.OwnerToken, id, new
            {
                type = "telegram", name = "bot", isActive = true, token = "123456:ABCDEF",
            })).StatusCode);
        var secretA = await SecretAsync(s.Tenant.TenantId, a);
        var secretB = await SecretAsync(s.Tenant.TenantId, b);
        Assert.NotEqual(secretA, secretB);

        static (string, string) H(string secret) => ("X-Telegram-Bot-Api-Secret-Token", secret);
        var ra = await PostWebhook("telegram", a, TgBody, H(secretA));
        var rb = await PostWebhook("telegram", b, TgBody, H(secretB)); // той самий chat_id:message_id в іншому боті
        Assert.Equal(1, (await Read<JsonElement>(ra)).GetProperty("accepted").GetInt32());
        Assert.Equal(1, (await Read<JsonElement>(rb)).GetProperty("accepted").GetInt32());
        Assert.Equal(2, await MessageCountAsync(s.Tenant.TenantId));

        // повторна доставка в той самий канал дедуплікується
        Assert.Equal(0, (await Read<JsonElement>(await PostWebhook("telegram", a, TgBody, H(secretA)))).GetProperty("accepted").GetInt32());
        Assert.Equal(0, (await Read<JsonElement>(await PostWebhook("telegram", b, TgBody, H(secretB)))).GetProperty("accepted").GetInt32());
        Assert.Equal(2, await MessageCountAsync(s.Tenant.TenantId));

        await using var ctx = _fx.Db.CreateContext(s.Tenant.TenantId);
        var keys = await ctx.Messages.Select(m => m.IdempotencyKey).ToListAsync();
        Assert.Contains(keys, k => k == $"telegram:{a:N}:42:7");
        Assert.Contains(keys, k => k == $"telegram:{b:N}:42:7");
    }

    // ---------- L4 ----------

    [SkippableFact]
    public async Task put_channel_with_id_owned_by_another_tenant_is_409_and_does_not_touch_it()
    {
        NeedDb();
        var one = await _h.CreateSalonAsync();
        var two = await _h.CreateSalonAsync();
        var id = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK, (await Put(one.OwnerToken, id, new
        {
            type = "telegram", name = "tenant-one-bot", isActive = true, token = "123456:ABCDEF",
        })).StatusCode);
        var secretOne = await SecretAsync(one.Tenant.TenantId, id);

        // M1: клієнтський webhookSecret відхиляється й не змінює збережений; порожній рядок його не стирає
        var chosen = await Put(one.OwnerToken, id, new { name = "tenant-one-bot", isActive = true, webhookSecret = "chosen-by-client" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, chosen.StatusCode);
        Assert.Equal("secret_not_applicable", await RegressionHarness.CodeAsync(chosen));
        Assert.Equal(HttpStatusCode.OK, (await Put(one.OwnerToken, id, new { name = "tenant-one-bot", isActive = true, webhookSecret = "" })).StatusCode);
        Assert.Equal(secretOne, await SecretAsync(one.Tenant.TenantId, id));

        var clash = await Put(two.OwnerToken, id, new { type = "telegram", name = "hijack", isActive = true, token = "999999:ZZZZZZ" });
        Assert.Equal(HttpStatusCode.Conflict, clash.StatusCode);
        Assert.Equal("channel_id_conflict", await RegressionHarness.CodeAsync(clash));
        Assert.DoesNotContain("tenant-one-bot", await clash.Content.ReadAsStringAsync());

        // канал власника не змінився і далі працює зі своїм секретом; другий tenant канал не бачить
        var list = await Read<JsonElement>(await _fx.Send(HttpMethod.Get, "/api/beauty/channels", bearer: one.OwnerToken, client: _client));
        Assert.Equal("tenant-one-bot", Assert.Single(list.EnumerateArray()).GetProperty("name").GetString());
        Assert.Empty((await Read<JsonElement>(await _fx.Send(HttpMethod.Get, "/api/beauty/channels", bearer: two.OwnerToken, client: _client))).EnumerateArray());
        Assert.Equal(HttpStatusCode.OK, (await PostWebhook("telegram", id, TgBody, ("X-Telegram-Bot-Api-Secret-Token", secretOne))).StatusCode);

        // власний повторний PUT (оновлення) працює
        Assert.Equal(HttpStatusCode.OK, (await Put(one.OwnerToken, id, new { name = "renamed", isActive = true })).StatusCode);
        // створення з новим id у другому tenant теж працює
        Assert.Equal(HttpStatusCode.OK, (await Put(two.OwnerToken, Guid.NewGuid(), new { type = "viber", name = "ok", isActive = true })).StatusCode);
    }
}
