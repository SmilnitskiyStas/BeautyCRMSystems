using BeautyCrm.Application.Features.BeautyCoupons;
using BeautyCrm.Infrastructure.AI.Beauty.Conversations;
using BeautyCrm.Infrastructure.Integrations.Channels;
using BeautyCrm.Tests.Conversations;
using BeautyCrm.Tests.Data;
using Microsoft.EntityFrameworkCore;

namespace BeautyCrm.Tests.Inbox;

/// <summary>§36.6: прийом, коли ШІ не обробляє канал - held, awaiting_staff_since (coalesce), contact_display_name.</summary>
public sealed class HeldIngestTests : IClassFixture<PostgresRlsFixture>
{
    private readonly PostgresRlsFixture _db;
    public HeldIngestTests(PostgresRlsFixture db) => _db = db;

    [SkippableFact]
    public async Task ingest_without_ai_holds_keeps_first_awaiting_mark_and_stores_a_cleaned_name()
    {
        var h = ChatHarness.Create(_db);
        var s = await h.SeedAsync(channelSettings: null);
        const string raw = "  Оля\n<b>Петренко</b>  ";

        await h.IngestAsync(s, "перше", name: raw);
        var first = await h.ConversationAsync(s);
        Assert.NotNull(first.AwaitingStaffSince);
        Assert.Equal(ConversationTurnProcessor.SafeProfileName(raw), first.ContactDisplayName);
        Assert.DoesNotContain("<", first.ContactDisplayName);

        await h.IngestAsync(s, "друге", name: null); // без імені - збережене лишається
        var second = await h.ConversationAsync(s);
        Assert.Equal(first.AwaitingStaffSince, second.AwaitingStaffSince);
        Assert.Equal(first.ContactDisplayName, second.ContactDisplayName);

        await h.IngestAsync(s, "третє", name: "Ірина");
        Assert.Equal("Ірина", (await h.ConversationAsync(s)).ContactDisplayName);

        Assert.All(await h.MessagesAsync(s), m => Assert.Equal("held", m.Status));
        Assert.Empty(await h.OutboundAsync(s));
    }

    [SkippableFact]
    public async Task held_ingest_masks_coupon_codes_like_the_pipeline_hold()
    {
        var h = ChatHarness.Create(_db);
        var s = await h.SeedAsync(channelSettings: null);
        const string raw = "мій промокод: SALE2026";
        Assert.NotEqual(raw, CouponCodeMasker.Mask(raw));

        await h.IngestAsync(s, raw);

        var m = (await h.MessagesAsync(s)).Single();
        Assert.Equal(("held", CouponCodeMasker.Mask(raw)), (m.Status, m.Body));
        Assert.DoesNotContain("SALE2026", m.Body);
    }

    [SkippableFact]
    public async Task concurrent_first_messages_of_a_new_client_are_all_stored_in_one_conversation()
    {
        var h = ChatHarness.Create(_db);
        h.DefaultTestLanguage = null;
        var s = await h.SeedAsync(channelSettings: null);
        const int rounds = 5, parallel = 6;

        for (var round = 0; round < rounds; round++)
        {
            var chat = $"7{round:D3}";
            var results = await Task.WhenAll(Enumerable.Range(0, parallel)
                .Select(i => Task.Run(() => h.IngestAsync(s, $"повідомлення {i}", chat: chat))));
            Assert.All(results, r => Assert.Equal(1, r.Fresh));
            Assert.Single(results.Select(r => r.Conversation).Distinct());
        }

        await using var ctx = _db.CreateContext(s.TenantId);
        Assert.Equal(rounds, await ctx.Conversations.CountAsync(c => c.ChannelId == s.ChannelId));
        Assert.Equal(rounds * parallel, await ctx.Messages.CountAsync(m => m.Conversation!.ChannelId == s.ChannelId));
    }

    [SkippableTheory]
    [InlineData("token_invalid", null)]
    [InlineData("token_missing", null)]
    [InlineData("telegram_set_webhook_failed", "telegram_set_webhook_failed")]
    [InlineData("instagram_subscribe_failed", "instagram_subscribe_failed")]
    public async Task successful_send_clears_only_token_errors(string before, string? after)
    {
        var h = ChatHarness.Create(_db);
        var s = await h.SeedAsync(channelSettings: null);
        await h.IngestAsync(s, "привіт");
        var messageId = (await h.MessagesAsync(s)).Single().Id;
        await using var ctx = _db.CreateContext(s.TenantId);
        await ctx.Channels.Where(c => c.Id == s.ChannelId)
            .ExecuteUpdateAsync(u => u.SetProperty(c => c.LastError, before).SetProperty(c => c.LastErrorAt, DateTimeOffset.UtcNow));

        await new EfChannelMessageRepository(ctx, new ChannelRequestContext()).MarkSentAsync(messageId, default);

        Assert.Equal(after, await ctx.Channels.Where(c => c.Id == s.ChannelId).Select(c => c.LastError).SingleAsync());
    }

    [SkippableFact]
    public async Task ingest_with_ai_keeps_received_and_does_not_mark_awaiting()
    {
        var h = ChatHarness.Create(_db);
        var s = await h.SeedAsync();
        await h.IngestAsync(s, "привіт");
        Assert.Equal("received", (await h.MessagesAsync(s)).Single().Status);
        Assert.Null((await h.ConversationAsync(s)).AwaitingStaffSince);
    }
}
