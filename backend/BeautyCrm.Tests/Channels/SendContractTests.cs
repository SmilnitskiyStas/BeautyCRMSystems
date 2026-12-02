using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using BeautyCrm.Infrastructure.Integrations.Channels;

namespace BeautyCrm.Tests.Channels;

/// <summary>
/// §36.8: спільні фікстури shared/channel-contracts/send/*.json - ті самі, що проганяє worker (channel-sender.contract.test.ts).
/// <c>channel_inactive</c> у .NET перевіряє OutboundDispatcher до адаптера (потрібна БД), тому тут фікстура неактивного
/// каналу звіряється лише на вміст; сам шлях - у ChannelConnectionApiTests.
/// </summary>
public sealed class SendContractTests
{
    private static readonly string Root = FindRoot();

    private static string FindRoot()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
        {
            var candidate = Path.Combine(d.FullName, "shared", "channel-contracts", "send");
            if (Directory.Exists(candidate)) return candidate;
        }
        throw new DirectoryNotFoundException("shared/channel-contracts/send not found");
    }

    public static IEnumerable<object[]> Fixtures() =>
        Directory.GetFiles(Root, "*.json").Order(StringComparer.Ordinal).Select(f => new object[] { Path.GetFileName(f) });

    private sealed class Creds(string? token) : IChannelCredentialsProvider
    {
        public ChannelCredentials? Get(string channel) => new(token, null, null, null);
    }

    private sealed class Provider(int status, string body) : HttpMessageHandler
    {
        public List<(string Method, string Url, string? Authorization, string? ContentType, string Body)> Calls = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Calls.Add((r.Method.Method, r.RequestUri!.ToString(), r.Headers.Authorization?.ToString(),
                r.Content?.Headers.ContentType?.MediaType, r.Content is null ? "" : await r.Content.ReadAsStringAsync(ct)));
            return new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }

    [Fact]
    public void minimum_fixture_set_is_present() => Assert.True(Fixtures().Count() >= 12);

    [Theory]
    [MemberData(nameof(Fixtures))]
    public async Task adapter_matches_fixture(string name)
    {
        var f = JsonNode.Parse(await File.ReadAllTextAsync(Path.Combine(Root, name)))!;
        var channel = f["channel"]!;
        var expect = f["expect"]!;
        var type = (string)channel["type"]!;
        if (!(bool)channel["isActive"]!)
        {
            Assert.Equal(ChannelSendCodes.ChannelInactive, (string)expect["code"]!);
            Assert.Null(f["request"]);
            return;
        }

        var message = f["message"]!;
        var response = f["response"];
        var provider = new Provider(response is null ? 200 : (int)response["status"]!, response?["json"]?.ToJsonString() ?? "{}");
        var creds = new Creds((string?)channel["token"]);
        IChannelAdapter adapter = type == "telegram"
            ? new TelegramAdapter(new HttpClient(provider), creds)
            : new InstagramAdapter(new HttpClient(provider), creds);
        var minutes = (int?)message["lastInboundMinutesAgo"];
        var outbound = new OutboundMessage(Guid.NewGuid(), type, (string)message["to"]!, (string)message["text"]!,
            minutes is null ? null : DateTimeOffset.UtcNow.AddMinutes(-minutes.Value));

        string outcome;
        string? externalId = null, code = null;
        int? retryAfter = null;
        try
        {
            externalId = (await adapter.SendAsync(outbound, default)).ExternalMessageId;
            outcome = "sent";
        }
        catch (PermanentChannelException ex) { outcome = "permanent"; code = ex.Code; }
        catch (TransientChannelException ex) { outcome = "transient"; retryAfter = ex.RetryAfterSec; }

        Assert.Equal((string)expect["outcome"]!, outcome);
        Assert.Equal((string?)expect["externalMessageId"], externalId);
        Assert.Equal((string?)expect["code"], code);
        Assert.Equal((int?)expect["retryAfterSec"], retryAfter);
        if (code is not null) Assert.True(ChannelSendCodes.IsKnown(code));

        var request = f["request"];
        if (request is null)
        {
            Assert.Empty(provider.Calls);
            return;
        }
        var call = Assert.Single(provider.Calls);
        Assert.Equal((string)request["method"]!, call.Method);
        Assert.Equal((string)request["url"]!, call.Url);
        Assert.Equal((string?)request["headers"]?["authorization"], call.Authorization);
        Assert.Equal("application/json", call.ContentType);
        using var expected = JsonDocument.Parse(request["json"]!.ToJsonString());
        using var actual = JsonDocument.Parse(call.Body);
        AssertJsonEqual(expected.RootElement, actual.RootElement);
    }

    private static void AssertJsonEqual(JsonElement expected, JsonElement actual)
    {
        Assert.Equal(expected.ValueKind, actual.ValueKind);
        if (expected.ValueKind == JsonValueKind.Object)
        {
            Assert.Equal(expected.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal),
                actual.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
            foreach (var p in expected.EnumerateObject()) AssertJsonEqual(p.Value, actual.GetProperty(p.Name));
        }
        else if (expected.ValueKind == JsonValueKind.String) Assert.Equal(expected.GetString(), actual.GetString());
        else Assert.Equal(expected.GetRawText(), actual.GetRawText());
    }
}
