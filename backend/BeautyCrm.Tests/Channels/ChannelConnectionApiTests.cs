using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Infrastructure.Integrations.Channels;
using BeautyCrm.Tests.Auth;
using BeautyCrm.Tests.Regression;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using static BeautyCrm.Tests.Auth.AuthApiFixture;

namespace BeautyCrm.Tests.Channels;

/// <summary>§36.3/§36.4 наскрізно на PostgreSQL: прив'язка, 409, disconnect, спільний Meta-webhook і два tenant, 429.</summary>
public sealed class ChannelConnectionApiTests : IClassFixture<AuthApiFixture>, IDisposable
{
    private const string AppSecret = "meta-app-secret-for-tests";
    private readonly AuthApiFixture _fx;
    private readonly RegressionHarness _h;
    private readonly List<IDisposable> _disposables = [];

    public ChannelConnectionApiTests(AuthApiFixture fx)
    {
        _fx = fx;
        _h = new RegressionHarness(fx);
    }

    public void Dispose() { foreach (var d in _disposables) d.Dispose(); }

    /// <summary>Токен тесту = "acc-{id}": верифікатор повертає {id}.</summary>
    private HttpClient Client(int webhookPermit = 600)
    {
        Skip.If(_fx.SkipReason is not null, _fx.SkipReason);
        var factory = _fx.Factory!.WithWebHostBuilder(b =>
        {
            b.UseSetting("Channels:EncryptionKey", Convert.ToBase64String(Enumerable.Range(30, 32).Select(i => (byte)i).ToArray()));
            b.UseSetting("Channels:Meta:AppSecret", AppSecret);
            b.UseSetting("Channels:Meta:VerifyToken", "handshake-token");
            b.UseSetting("Webhooks:RateLimit:PermitPerMinutePerIp", webhookPermit.ToString());
            b.ConfigureTestServices(s => s.Replace(ServiceDescriptor.Singleton<IChannelAccountVerifier>(
                new FakeAccountVerifier((_, token) => ChannelVerifyResult.Ok(new ChannelAccount(token["acc-".Length..], "@salon"))))));
        });
        _disposables.Add(factory);
        return factory.CreateClient();
    }

    private Task<HttpResponseMessage> Put(HttpClient c, string owner, Guid id, string account, string type = "instagram") =>
        _fx.Send(HttpMethod.Put, $"/api/beauty/channels/{id}", new { type, name = type, isActive = true, token = "acc-" + account }, owner, client: c);

    private static async Task<HttpResponseMessage> Meta(HttpClient c, string body, string secret = AppSecret)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/beauty/webhooks/meta")
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json"),
        };
        req.Headers.Add("X-Hub-Signature-256",
            "sha256=" + Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant());
        return await c.SendAsync(req);
    }

    private static string Entry(string account, string mid, string text) =>
        $$$"""{"id":"{{{account}}}","time":1,"messaging":[{"sender":{"id":"u1"},"recipient":{"id":"{{{account}}}"},"timestamp":1700000000000,"message":{"mid":"{{{mid}}}","text":"{{{text}}}"}}]}""";

    private static string Envelope(params string[] entries) => $$"""{"object":"instagram","entry":[{{string.Join(',', entries)}}]}""";

    private async Task<List<string>> BodiesAsync(Guid tenantId)
    {
        await using var ctx = _fx.Db.CreateContext(tenantId);
        return await ctx.Messages.Select(m => m.Body).ToListAsync();
    }

    private sealed class Graph : HttpMessageHandler
    {
        public readonly List<(string Method, string Url, string? Authorization)> Calls = [];
        public HttpStatusCode Status = HttpStatusCode.OK;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Calls.Add((r.Method.Method, r.RequestUri!.ToString(), r.Headers.Authorization?.ToString()));
            return Task.FromResult(new HttpResponseMessage(Status) { Content = new StringContent("{\"success\":true}") });
        }
    }

    [SkippableFact]
    public async Task instagram_token_save_subscribes_account_to_messages_and_keeps_channel_on_failure()
    {
        Skip.If(_fx.SkipReason is not null, _fx.SkipReason);
        var graph = new Graph();
        var factory = _fx.Factory!.WithWebHostBuilder(b =>
        {
            b.UseSetting("Channels:EncryptionKey", Convert.ToBase64String(Enumerable.Range(30, 32).Select(i => (byte)i).ToArray()));
            b.ConfigureTestServices(s =>
            {
                s.Replace(ServiceDescriptor.Singleton<IChannelAccountVerifier>(new FakeAccountVerifier()));
                s.Replace(ServiceDescriptor.Scoped<IChannelWebhookRegistrar, HttpChannelWebhookRegistrar>());
                s.Replace(ServiceDescriptor.Singleton(new ChannelProviderHttp(new HttpClient(graph))));
            });
        });
        _disposables.Add(factory);
        var c = factory.CreateClient();
        var salon = await _h.CreateSalonAsync();
        var id = Guid.NewGuid();
        var body = new { type = "instagram", name = "ig", isActive = true, token = "IGTOKEN-ABCD" };

        var ok = await _fx.Send(HttpMethod.Put, $"/api/beauty/channels/{id}", body, salon.OwnerToken, client: c);
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(("POST", "https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=messages", "Bearer IGTOKEN-ABCD"),
            Assert.Single(graph.Calls));
        Assert.DoesNotContain("instagram_subscribe_failed", await ok.Content.ReadAsStringAsync());

        graph.Status = HttpStatusCode.BadRequest;
        var failed = await _fx.Send(HttpMethod.Put, $"/api/beauty/channels/{id}", body with { token = "IGTOKEN-EFGH" }, salon.OwnerToken, client: c);
        Assert.Equal(HttpStatusCode.OK, failed.StatusCode);
        var json = await failed.Content.ReadAsStringAsync();
        Assert.Contains("\"lastError\":\"instagram_subscribe_failed\"", json);
        Assert.Contains("********EFGH", json);
    }

    [SkippableFact]
    public async Task one_meta_post_delivers_each_entry_only_to_its_tenant()
    {
        var c = Client();
        var a = await _h.CreateSalonAsync();
        var b = await _h.CreateSalonAsync();
        var (accA, accB) = ($"a{Guid.NewGuid():N}", $"b{Guid.NewGuid():N}");
        var idA = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK, (await Put(c, a.OwnerToken, idA, accA)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Put(c, b.OwnerToken, Guid.NewGuid(), accB)).StatusCode);

        var body = Envelope(Entry(accA, "m-a", "for A"), Entry(accB, "m-b", "for B"), Entry("nobody", "m-x", "lost"));
        var r = await Meta(c, body);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal(2, (await Read<JsonElement>(r)).GetProperty("accepted").GetInt32());
        Assert.Equal(["for A"], await BodiesAsync(a.Tenant.TenantId));
        Assert.Equal(["for B"], await BodiesAsync(b.Tenant.TenantId));
        Assert.Equal(0, (await Read<JsonElement>(await Meta(c, body))).GetProperty("accepted").GetInt32()); // повтор безпечний

        await using var ctx = _fx.Db.CreateContext(a.Tenant.TenantId);
        Assert.NotNull((await ctx.Channels.SingleAsync(x => x.Id == idA)).LastInboundAt);
    }

    [SkippableFact]
    public async Task account_is_exclusive_until_disconnect_and_disconnected_channel_receives_nothing()
    {
        var c = Client();
        var a = await _h.CreateSalonAsync();
        var b = await _h.CreateSalonAsync();
        var account = $"x{Guid.NewGuid():N}";
        var id = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK, (await Put(c, a.OwnerToken, id, account)).StatusCode);

        var clash = await Put(c, b.OwnerToken, Guid.NewGuid(), account);
        Assert.Equal(HttpStatusCode.Conflict, clash.StatusCode);
        Assert.Equal("external_account_in_use", await RegressionHarness.CodeAsync(clash));

        var path = $"/api/beauty/channels/{id}/disconnect";
        Assert.Equal(HttpStatusCode.NotFound, (await _fx.Send(HttpMethod.Post, path, bearer: b.OwnerToken, client: c)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await _fx.Send(HttpMethod.Post, path, bearer: a.OwnerToken, client: c)).StatusCode);

        Assert.Equal(0, (await Read<JsonElement>(await Meta(c, Envelope(Entry(account, "m1", "late"))))).GetProperty("accepted").GetInt32());
        var dto = Assert.Single((await Read<JsonElement>(await _fx.Send(HttpMethod.Get, "/api/beauty/channels", bearer: a.OwnerToken, client: c))).EnumerateArray());
        Assert.False(dto.GetProperty("isActive").GetBoolean());
        Assert.Equal("", dto.GetProperty("maskedToken").GetString());
        Assert.Equal(JsonValueKind.Null, dto.GetProperty("externalAccountId").ValueKind);

        Assert.Equal(HttpStatusCode.OK, (await Put(c, b.OwnerToken, Guid.NewGuid(), account)).StatusCode);
    }

    [SkippableFact]
    public async Task meta_webhook_handshake_signature_and_rate_limit()
    {
        var c = Client(webhookPermit: 3);
        var ok = await c.GetAsync("/api/beauty/webhooks/meta?hub.mode=subscribe&hub.verify_token=handshake-token&hub.challenge=42");
        Assert.Equal("42", await ok.Content.ReadAsStringAsync());
        Assert.Equal("text/plain", ok.Content.Headers.ContentType!.MediaType);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Meta(c, Envelope(), "wrong")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Meta(c, Envelope())).StatusCode);
        var limited = await Meta(c, Envelope());
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Equal("rate_limited", await RegressionHarness.CodeAsync(limited));
    }
}
