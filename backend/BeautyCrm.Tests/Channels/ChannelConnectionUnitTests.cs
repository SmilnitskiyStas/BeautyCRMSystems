using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Integrations.Channels;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace BeautyCrm.Tests.Channels;

/// <summary>§36.3/§36.4 без БД: PUT-сервіс, whoami, підпис Meta (без доступу до БД), парсер подій.</summary>
public sealed class ChannelConnectionUnitTests
{
    private sealed class Store(ChannelRecord? existing = null) : IChannelSettingsStore
    {
        public UpsertChannelRequest? Request;
        public ChannelAccount? Account;
        public bool Conversations, InUse;
        public string? LastError;

        public Task<IReadOnlyList<ChannelRecord>> ListAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ChannelRecord>>([]);
        public Task<ChannelRecord?> GetAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Request is null ? existing : Record(id) with { LastError = LastError });
        public Task<bool> LocationExistsAsync(Guid locationId, CancellationToken ct) => Task.FromResult(true);
        public Task<ChannelRecord?> UpsertAsync(Guid id, UpsertChannelRequest req, ChannelAccount? account, CancellationToken ct)
        {
            if (InUse) throw new ExternalAccountInUseException();
            (Request, Account) = (req, account);
            return Task.FromResult<ChannelRecord?>(Record(id));
        }
        public Task<bool> HasConversationsAsync(Guid channelId, CancellationToken ct) => Task.FromResult(Conversations);
        public Task<bool> DisconnectAsync(Guid id, CancellationToken ct) => Task.FromResult(existing is not null);
        public Task SetLastErrorAsync(Guid id, string code, CancellationToken ct) { LastError = code; return Task.CompletedTask; }

        private ChannelRecord Record(Guid id) =>
            new(id, Request!.Type ?? existing!.Type, Request.Name, null, Request.IsActive, "abcd", Request.WebhookSecret is not null, null,
                ExternalAccountId: Account?.Id);
    }

    private static ChannelVerifyResult Account(string id) => ChannelVerifyResult.Ok(new ChannelAccount(id, "@x"));

    private static UpsertChannelRequest Req(string type, string? token = "123:abc", string? externalId = null, string? appSecret = null) =>
        new(type, "c", null, true, token, null, null, appSecret, null, externalId);

    private static ChannelRecord Existing(string type, string? bound = null, string? previous = null) =>
        new(Guid.NewGuid(), type, "c", null, true, "abcd", true, null, ExternalAccountId: bound, PreviousExternalAccountId: previous);

    private static async Task<string?> CodeAsync(Store store, UpsertChannelRequest req, ChannelVerifyResult? verify = null) =>
        (await new ChannelSettingsService(store, new FakeAccountVerifier((_, _) => verify ?? Account("A")), new FakeWebhookRegistrar())
            .UpsertAsync(Guid.NewGuid(), req, default)).Error?.Code;

    [Fact]
    public async Task put_maps_verification_and_binding_errors_and_stores_nothing()
    {
        var store = new Store();
        Assert.Equal("token_invalid", await CodeAsync(store, Req("telegram"), ChannelVerifyResult.TokenInvalid));
        Assert.Equal("provider_unavailable", await CodeAsync(store, Req("telegram"), ChannelVerifyResult.Unavailable));
        Assert.Equal("token_invalid", await CodeAsync(store, Req("instagram", token: "  ")));
        Assert.Equal("external_account_mismatch", await CodeAsync(store, Req("instagram", externalId: "B")));
        Assert.Equal("secret_not_applicable", await CodeAsync(store, Req("instagram", appSecret: "s")));
        Assert.Null(store.Request);
        Assert.Equal("external_account_in_use", await CodeAsync(new Store { InUse = true }, Req("telegram")));
    }

    [Theory]
    [InlineData("A0", null)]
    [InlineData(null, "A0")] // після disconnect прив'язка пам'ятається
    public async Task another_account_is_forbidden_only_for_a_channel_with_conversations(string? bound, string? previous)
    {
        var existing = Existing("instagram", bound, previous);
        Assert.Equal("external_account_change_forbidden", await CodeAsync(new Store(existing) { Conversations = true }, Req("instagram")));
        Assert.Null(await CodeAsync(new Store(existing), Req("instagram")));
        Assert.Null(await CodeAsync(new Store(existing) { Conversations = true }, Req("instagram"), Account("A0")));
    }

    [Fact]
    public async Task telegram_secret_is_generated_once_and_webhook_failure_does_not_fail_put()
    {
        var store = new Store();
        var registrar = new FakeWebhookRegistrar(false);
        var sut = new ChannelSettingsService(store, new FakeAccountVerifier((_, _) => Account("77")), registrar);
        var result = await sut.UpsertAsync(Guid.NewGuid(), Req("telegram"), default);

        Assert.True(result.IsOk);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", store.Request!.WebhookSecret!);
        Assert.Single(registrar.Calls);
        Assert.Equal("telegram_set_webhook_failed", result.Value!.LastError);
        Assert.Equal("77", result.Value.ExternalAccountId);
        Assert.DoesNotContain(store.Request.WebhookSecret!, JsonSerializer.Serialize(result.Value));

        var again = new Store(Existing("telegram", "77"));
        await new ChannelSettingsService(again, new FakeAccountVerifier((_, _) => Account("77")), new FakeWebhookRegistrar())
            .UpsertAsync(Guid.NewGuid(), Req("telegram"), default);
        Assert.Null(again.Request!.WebhookSecret); // наявний секрет не перегенеровується

        var otherBot = new Store(Existing("telegram", "77"));
        await new ChannelSettingsService(otherBot, new FakeAccountVerifier((_, _) => Account("88")), new FakeWebhookRegistrar())
            .UpsertAsync(Guid.NewGuid(), Req("telegram"), default);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", otherBot.Request!.WebhookSecret!); // інший бот - новий секрет
    }

    [Fact]
    public async Task telegram_client_webhook_secret_is_rejected_and_nothing_is_stored()
    {
        var store = new Store(Existing("telegram", "A"));
        Assert.Equal("secret_not_applicable", await CodeAsync(store, Req("telegram", token: null) with { WebhookSecret = "mine" }));
        Assert.Equal("secret_not_applicable", await CodeAsync(store, Req("telegram") with { WebhookSecret = "mine" }));
        Assert.Null(store.Request);
    }

    [Fact]
    public async Task instagram_token_save_subscribes_and_failure_is_recorded_without_failing_put()
    {
        var registrar = new FakeWebhookRegistrar(false);
        var result = await new ChannelSettingsService(new Store(), new FakeAccountVerifier(), registrar)
            .UpsertAsync(Guid.NewGuid(), Req("instagram"), default);
        Assert.True(result.IsOk);
        Assert.Single(registrar.InstagramCalls);
        Assert.Empty(registrar.Calls);
        Assert.Equal("instagram_subscribe_failed", result.Value!.LastError);

        var ok = new FakeWebhookRegistrar(true);
        var saved = await new ChannelSettingsService(new Store(), new FakeAccountVerifier(), ok).UpsertAsync(Guid.NewGuid(), Req("instagram"), default);
        Assert.Null(saved.Value!.LastError);
        await new ChannelSettingsService(new Store(Existing("instagram", "A")), new FakeAccountVerifier(), ok)
            .UpsertAsync(Guid.NewGuid(), Req("instagram", token: null), default);
        Assert.Single(ok.InstagramCalls); // без токена в запиті підписка не повторюється
    }

    [Fact]
    public async Task meta_channel_has_shared_webhook_path_and_unconnectable_types_are_not_verified()
    {
        var verifier = new FakeAccountVerifier();
        var sut = new ChannelSettingsService(new Store(), verifier, new FakeWebhookRegistrar());
        var ig = await sut.UpsertAsync(Guid.NewGuid(), Req("instagram"), default);
        Assert.Equal("/api/beauty/webhooks/meta", ig.Value!.WebhookPath);
        Assert.Equal(1, verifier.Calls);
        await new ChannelSettingsService(new Store(), verifier, new FakeWebhookRegistrar()).UpsertAsync(Guid.NewGuid(), Req("facebook"), default);
        Assert.Equal(1, verifier.Calls);
        Assert.Equal("channel_not_found", (await sut.DisconnectAsync(Guid.NewGuid(), default)).Error!.Code);
    }

    // ---------- whoami ----------

    private sealed class Whoami(HttpStatusCode status, string body) : HttpMessageHandler
    {
        public HttpRequestMessage? Last;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Last = r;
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body) });
        }
    }

    private static HttpChannelAccountVerifier Verifier(HttpMessageHandler h) => new(new ChannelProviderHttp(new HttpClient(h)), new MetaPlatformOptions());

    [Fact]
    public async Task whoami_reads_account_id_from_provider()
    {
        var tg = new Whoami(HttpStatusCode.OK, """{"ok":true,"result":{"id":700111,"is_bot":true,"username":"salon_bot"}}""");
        var r = await Verifier(tg).VerifyAsync("telegram", "700111:AAA", default);
        Assert.Equal(("700111", "@salon_bot"), (r.Account!.Id, r.Account.Label));

        var ig = new Whoami(HttpStatusCode.OK, """{"data":[{"user_id":"178414","username":"salon"}]}""");
        var i = await Verifier(ig).VerifyAsync("instagram", "IGAAtoken", default);
        Assert.Equal(("178414", "@salon"), (i.Account!.Id, i.Account.Label));
        Assert.Equal("https://graph.instagram.com/v21.0/me?fields=user_id,username", ig.Last!.RequestUri!.ToString());
        Assert.Equal("Bearer IGAAtoken", ig.Last.Headers.Authorization!.ToString());
    }

    [Theory]
    [InlineData(401, "{}", ChannelVerifyStatus.TokenInvalid)]
    [InlineData(400, """{"error":{"code":190}}""", ChannelVerifyStatus.TokenInvalid)]
    [InlineData(400, """{"error":{"code":4}}""", ChannelVerifyStatus.Unavailable)]
    [InlineData(429, "{}", ChannelVerifyStatus.Unavailable)]
    [InlineData(503, "", ChannelVerifyStatus.Unavailable)]
    [InlineData(200, "<html>", ChannelVerifyStatus.Unavailable)]
    public async Task whoami_classifies_failures(int status, string body, ChannelVerifyStatus expected) =>
        Assert.Equal(expected, (await Verifier(new Whoami((HttpStatusCode)status, body)).VerifyAsync("instagram", "t", default)).Status);

    [Theory]
    [InlineData("telegram", "123:abc/../deleteWebhook")]
    [InlineData("telegram", "nocolon")]
    [InlineData("instagram", "a\r\nX-Evil: 1")]
    public async Task whoami_does_not_send_malformed_tokens(string type, string token)
    {
        var h = new Whoami(HttpStatusCode.OK, "{}");
        Assert.Equal(ChannelVerifyStatus.TokenInvalid, (await Verifier(h).VerifyAsync(type, token, default)).Status);
        Assert.Null(h.Last);
    }

    [Fact]
    public async Task mock_verifier_accepts_only_mock_tokens_of_the_same_type()
    {
        var v = new MockChannelAccountVerifier();
        Assert.Equal("42", (await v.VerifyAsync("instagram", "mock:instagram:42", default)).Account!.Id);
        Assert.Equal(ChannelVerifyStatus.TokenInvalid, (await v.VerifyAsync("telegram", "mock:instagram:42", default)).Status);
        Assert.Equal(ChannelVerifyStatus.TokenInvalid, (await v.VerifyAsync("telegram", "123:abc", default)).Status);
    }

    // ---------- Meta webhook ----------

    private static string Sign(string secret, byte[] body) => "sha256=" + Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body)).ToLowerInvariant();

    private sealed class NoScopes : IServiceScopeFactory
    {
        public IServiceScope CreateScope() => throw new InvalidOperationException("no scope expected");
    }

    private sealed class NoSecrets : ISecretProtector
    {
        public string Protect(string plaintext) => throw new InvalidOperationException();
        public string Unprotect(string ciphertext) => throw new InvalidOperationException();
    }

    /// <summary>ChannelDirectory без рядка з'єднання: будь-яка спроба читати БД кидає виняток.</summary>
    private static MetaWebhookService Meta(string? appSecret = "app-secret", string? previous = null) => new(
        new MetaPlatformOptions { AppSecret = appSecret, AppSecretPrevious = previous, VerifyToken = "verify-me" },
        new ChannelDirectory(new ConfigurationBuilder().Build(), new NoSecrets()), new NoScopes(), NullLogger<MetaWebhookService>.Instance);

    private static readonly byte[] KnownBody = Encoding.UTF8.GetBytes("""{"object":"instagram","entry":[{"id":"178414","messaging":[]}]}""");

    [Fact]
    public async Task signature_is_checked_before_anything_is_parsed_or_read()
    {
        var notJson = Encoding.UTF8.GetBytes("{oops");
        foreach (var header in new[] { null, "", "sha256=00", Sign("other", KnownBody), Sign("app-secret", notJson) })
            Assert.Equal(MetaWebhookOutcome.InvalidSignature, (await Meta().HandleAsync(KnownBody, header, default)).Outcome);
        Assert.Equal(MetaWebhookOutcome.InvalidSignature, (await Meta().HandleAsync(notJson, "sha256=zz", default)).Outcome);
        Assert.Equal(MetaWebhookOutcome.BadPayload, (await Meta().HandleAsync(notJson, Sign("app-secret", notJson), default)).Outcome);
        Assert.Equal(MetaWebhookOutcome.Disabled, (await Meta(appSecret: null).HandleAsync(KnownBody, Sign("", KnownBody), default)).Outcome);
        // Контроль: з вірним підписом пошук каналу справді йде в БД (тут її немає -> тимчасовий збій).
        Assert.Equal(MetaWebhookOutcome.TemporaryFailure, (await Meta().HandleAsync(KnownBody, Sign("app-secret", KnownBody), default)).Outcome);
    }

    [Fact]
    public async Task previous_secret_works_and_other_objects_are_accepted_without_lookup()
    {
        var page = Encoding.UTF8.GetBytes("""{"object":"page","entry":[{"id":"1"}]}""");
        var unknown = Encoding.UTF8.GetBytes("""{"object":"user","entry":[]}""");
        Assert.Equal(new MetaWebhookResult(MetaWebhookOutcome.Accepted), await Meta("new", "old").HandleAsync(page, Sign("old", page), default));
        Assert.Equal(new MetaWebhookResult(MetaWebhookOutcome.Accepted), await Meta("new", "old").HandleAsync(unknown, Sign("new", unknown), default));
        Assert.Equal(MetaWebhookOutcome.InvalidSignature, (await Meta("new", "old").HandleAsync(page, Sign("older", page), default)).Outcome);
    }

    [Fact]
    public void handshake_requires_exact_token_mode_and_safe_challenge()
    {
        var meta = Meta();
        Assert.True(meta.VerifyHandshake("subscribe", "verify-me", "123456"));
        Assert.False(meta.VerifyHandshake("subscribe", "app-secret", "123456"));
        Assert.False(meta.VerifyHandshake("unsubscribe", "verify-me", "123456"));
        Assert.False(meta.VerifyHandshake("subscribe", "verify-me", "<script>"));
        Assert.False(meta.VerifyHandshake("subscribe", "verify-me", null));
    }

    [Fact]
    public void parser_keeps_only_client_text_addressed_to_the_routed_account()
    {
        using var doc = JsonDocument.Parse("""
        [{"id":"p","messaging":[
          {"sender":{"id":"u1"},"recipient":{"id":"p"},"timestamp":1700000000000,"message":{"mid":"m1","text":"Hi"}},
          {"sender":{"id":"u1"},"recipient":{"id":"other"},"message":{"mid":"m2","text":"foreign"}},
          {"sender":{"id":"p"},"recipient":{"id":"u1"},"message":{"mid":"m3","text":"echo","is_echo":true}},
          {"sender":{"id":"u1"},"recipient":{"id":"p"},"message":{"mid":"m4","is_deleted":true}},
          {"sender":"broken","recipient":{"id":"p"},"message":{"mid":"m5","text":"x"}},
          {"sender":{"id":"u1"},"recipient":{"id":"p"},"read":{"mid":"m1"}},
          {"sender":{"id":"u1"},"recipient":{"id":"p"},"timestamp":99999999999999,"message":{"mid":"m6","text":"future"}}
        ]}]
        """);
        var parsed = InstagramMetaParser.Parse(doc.RootElement.EnumerateArray().ToList(), "p");
        Assert.Equal(["m1", "m6"], parsed.Select(m => m.ExternalMessageId));
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1700000000000), parsed[0].ReceivedAt);
        Assert.True(parsed[1].ReceivedAt <= DateTimeOffset.UtcNow);
    }
}
