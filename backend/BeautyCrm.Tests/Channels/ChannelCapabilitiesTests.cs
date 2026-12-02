using System.Text.Json;
using System.Text.Json.Nodes;
using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Entities;

namespace BeautyCrm.Tests.Channels;

/// <summary>§36.1: .NET-таблиця можливостей збігається зі спільною фікстурою (її ж читає worker). Без БД.</summary>
public class ChannelCapabilitiesTests
{
    private static readonly string[] Types = Enum.GetValues<ChannelType>().Select(EnumText<ChannelType>.ToDb).ToArray();

    private static JsonObject Fixture()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var f = Path.Combine(dir.FullName, "shared", "channel-contracts", "capabilities.json");
            if (File.Exists(f)) return JsonNode.Parse(File.ReadAllText(f))!.AsObject();
        }
        throw new FileNotFoundException("shared/channel-contracts/capabilities.json not found above " + AppContext.BaseDirectory);
    }

    [Fact]
    public void every_channel_type_matches_the_shared_fixture()
    {
        var fixture = Fixture();
        Assert.Equal(Types.Order(), fixture.Select(p => p.Key).Order());
        var web = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        foreach (var (type, expected) in fixture)
        {
            var actual = JsonSerializer.SerializeToNode(ChannelCapabilities.For(type), web);
            Assert.True(JsonNode.DeepEquals(expected, actual), $"{type}: {actual!.ToJsonString()}");
        }
    }

    [Fact]
    public void only_telegram_has_the_ai_assistant() =>
        Assert.Equal(["telegram"], Types.Where(t => ChannelCapabilities.For(t).AiAssistant));
}
