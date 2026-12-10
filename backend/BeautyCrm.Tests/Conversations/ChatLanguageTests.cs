using System.Text.RegularExpressions;
using BeautyCrm.Infrastructure.AI.Beauty;
using BeautyCrm.Infrastructure.AI.Beauty.Conversations;
using BeautyCrm.Infrastructure.Integrations.Channels;
using BeautyCrm.Tests.Data;
using Microsoft.EntityFrameworkCore;

namespace BeautyCrm.Tests.Conversations;

/// <summary>Мова спілкування бота: словники, форматування, дефолт en, вибір і збереження мови (реальний PostgreSQL, fake Telegram).</summary>
public sealed class ChatLanguageTests : IClassFixture<PostgresRlsFixture>
{
    private readonly PostgresRlsFixture _db;
    public ChatLanguageTests(PostgresRlsFixture db) => _db = db;

    // ------------------------------------------------------------ словники й форматування (без БД)

    [Fact]
    public void dictionaries_have_identical_non_empty_keys_and_placeholders()
    {
        Assert.Equal(ChatStrings.Uk.Keys.OrderBy(k => k, StringComparer.Ordinal), ChatStrings.En.Keys.OrderBy(k => k, StringComparer.Ordinal));
        Assert.Equal(ChatStrings.Uk.Keys.OrderBy(k => k, StringComparer.Ordinal), ChatStrings.Pl.Keys.OrderBy(k => k, StringComparer.Ordinal));
        static string Ph(string s) => string.Join(",", Regex.Matches(s, @"\{(\d+)\}").Select(m => m.Groups[1].Value).OrderBy(x => x, StringComparer.Ordinal));
        foreach (var (key, uk) in ChatStrings.Uk)
        {
            var en = ChatStrings.En[key];
            Assert.False(string.IsNullOrWhiteSpace(uk), $"uk:{key} is empty");
            Assert.False(string.IsNullOrWhiteSpace(en), $"en:{key} is empty");
            Assert.Equal(Ph(uk), Ph(en));
            var pl = ChatStrings.Pl[key];
            Assert.False(string.IsNullOrWhiteSpace(pl), $"pl:{key} is empty");
            Assert.Equal(Ph(uk), Ph(pl));
            Assert.Equal(uk.Count(c => c == '\n'), pl.Count(c => c == '\n'));
        }
    }

    [Fact]
    public void polish_texts_are_polish_not_ukrainian_or_english_copies()
    {
        Assert.DoesNotContain(ChatStrings.Pl, kv => Regex.IsMatch(kv.Value, "[А-Яа-яІіЇїЄє]") && kv.Key != "language.btn_uk" && kv.Key != "language.text_hint");
        Assert.Contains(ChatStrings.Pl, kv => Regex.IsMatch(kv.Value, "[ąćęłńóśźż]"));
        Assert.Equal("pl", ChatLanguages.Normalize(" PL "));
        Assert.Equal(["en", "uk", "pl"], ChatLanguages.All);
    }

    [Fact]
    public void polish_formats_use_24h_comma_and_polish_names()
    {
        var d = new DateTime(2026, 10, 31, 14, 30, 0);
        Assert.Equal("31.10", ChatFormat.ShortDate("pl", d));
        Assert.Equal("14:30", ChatFormat.Time("pl", d));
        Assert.Equal("sob", ChatFormat.Weekday("pl", d.DayOfWeek));
        Assert.Equal("października", ChatFormat.Month("pl", 10));
        Assert.Equal("900 ₴", ChatFormat.Money("pl", 900m, "грн"));
        Assert.Equal("900,5", ChatFormat.Number("pl", 900.5m));
        Assert.Equal("45 min", ChatFormat.Minutes("pl", 45));
    }

    [Theory]
    [InlineData("Polski", "pl")]
    [InlineData("po polsku", "pl")]
    [InlineData("Polish", "pl")]
    public void polish_text_is_parsed(string text, string expected) => Assert.Equal(expected, ChatLanguageParser.Parse(text));

    [Fact]
    public void english_texts_do_not_contain_cyrillic_except_the_language_names()
    {
        var allowed = new HashSet<string> { "language.btn_uk", "language.text_hint" };
        foreach (var (key, en) in ChatStrings.En)
            if (!allowed.Contains(key)) Assert.False(Regex.IsMatch(en, "[А-Яа-яІіЇїЄє]"), $"en:{key} has Cyrillic: {en}");
    }

    [Theory]
    [InlineData(null, "en")]
    [InlineData("", "en")]
    [InlineData("de", "en")]
    [InlineData("EN", "en")]
    [InlineData("uk", "uk")]
    [InlineData(" UK ", "uk")]
    public void normalize_defaults_to_english(string? code, string expected) => Assert.Equal(expected, ChatLanguages.Normalize(code));

    [Fact]
    public void formats_dates_time_and_prices_per_language()
    {
        var d = new DateTime(2026, 10, 31, 14, 30, 0);
        Assert.Equal("31.10", ChatFormat.ShortDate("uk", d));
        Assert.Equal("Oct 31", ChatFormat.ShortDate("en", d));
        Assert.Equal("14:30", ChatFormat.Time("uk", d));
        Assert.Equal("2:30 PM", ChatFormat.Time("en", d));
        Assert.Equal("сб", ChatFormat.Weekday("uk", d.DayOfWeek));
        Assert.Equal("Sat", ChatFormat.Weekday("en", d.DayOfWeek));
        Assert.Equal("жовтня", ChatFormat.Month("uk", 10));
        Assert.Equal("Oct", ChatFormat.Month("en", 10));
        Assert.Equal("900 ₴", ChatFormat.Money("uk", 900m, "грн"));
        Assert.Equal("₴900", ChatFormat.Money("en", 900m, "грн"));
        Assert.Equal("900 USD", ChatFormat.Money("en", 900m, "USD"));
        Assert.Equal("45 хв", ChatFormat.Minutes("uk", 45));
        Assert.Equal("45 min", ChatFormat.Minutes("en", 45));
    }

    [Theory]
    [InlineData("English", "en")]
    [InlineData("english", "en")]
    [InlineData("Українська", "uk")]
    [InlineData("українська", "uk")]
    public void language_text_is_parsed(string text, string expected) => Assert.Equal(expected, ChatLanguageParser.Parse(text));

    // ------------------------------------------------------------ чат: дефолт і вибір

    private static ChatAssistantOptions Roomy() => new()
    {
        Enabled = true, SweepMinAge = TimeSpan.Zero, MaxTemplateRepliesPerConversationPerMinute = 100, MaxTurnsPerConversationPerMinute = 100,
    };

    private (ChatHarness H, Task<ChatSeed> S) New(bool buttons = true)
    {
        var h = ChatHarness.Create(_db, Roomy(), extraConfig: new Dictionary<string, string?> { ["ChatButtons:Enabled"] = buttons ? "true" : "false" });
        h.DefaultTestLanguage = null; // справжній дефолт: нова розмова без мови
        return (h, h.SeedAsync());
    }

    private static string? Language(Infrastructure.Data.Entities.Conversation c) => c.Language;

    [SkippableFact]
    public async Task first_start_asks_for_the_language_and_greets_in_the_chosen_one()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "/start", kind: InboundKinds.Command);

        var invite = h.Bot.Messages.First();
        Assert.Equal(ChatTemplates.LanguageFirst(true), invite.Text);
        Assert.Contains("\"i:len\"", invite.Markup);
        Assert.Contains("\"i:luk\"", invite.Markup);
        Assert.Null(Language(await h.ConversationAsync(s))); // ще не обирали: читається як en

        await h.PressAsync(s, "i:luk", invite.MessageId.ToString());
        Assert.Equal("uk", (await h.ConversationAsync(s)).Language);
        Assert.Equal(ChatTemplates.LanguageSetFirst("uk"), h.Bot.Messages.Last().Text); // підтвердження + привітання українською
        Assert.Contains(ChatTemplates.Greeting("uk"), h.Bot.Messages.Last().Text);
    }

    [SkippableFact]
    public async Task start_after_the_choice_gives_only_the_greeting()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "English");
        await h.SayAsync(s, "/start", kind: InboundKinds.Command);
        Assert.Equal(ChatTemplates.Greeting("en"), h.Bot.Messages.Last().Text);
    }

    [SkippableFact]
    public async Task language_command_offers_both_languages()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "/language", kind: InboundKinds.Command);

        var last = h.Bot.Messages.Last();
        Assert.Contains("Choose your language", last.Text);
        Assert.Contains("\"i:len\"", last.Markup);
        Assert.Contains("\"i:luk\"", last.Markup);
        Assert.Contains("\"i:lpl\"", last.Markup);
    }

    [SkippableFact]
    public async Task language_button_saves_choice_and_switches_replies()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "/language", kind: InboundKinds.Command);
        var menu = h.Bot.Messages.Last();

        await h.PressAsync(s, "i:luk", menu.MessageId.ToString());
        Assert.Equal("uk", (await h.ConversationAsync(s)).Language);
        Assert.Equal(ChatTemplates.LanguageSetFirst("uk"), h.Bot.Messages.Last().Text); // перший вибір: з привітанням

        await h.SayAsync(s, "/start", kind: InboundKinds.Command);
        Assert.Equal(ChatTemplates.Greeting("uk"), h.Bot.Messages.Last().Text);

        await h.SayAsync(s, "/language", kind: InboundKinds.Command);
        await h.PressAsync(s, "i:len", h.Bot.Messages.Last().MessageId.ToString());
        Assert.Equal("en", (await h.ConversationAsync(s)).Language);
        await h.SayAsync(s, "/start", kind: InboundKinds.Command);
        Assert.Equal(ChatTemplates.Greeting("en"), h.Bot.Messages.Last().Text);
    }

    [SkippableFact]
    public async Task polish_button_saves_choice_and_greets_in_polish()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "/language", kind: InboundKinds.Command);
        await h.PressAsync(s, "i:lpl", h.Bot.Messages.Last().MessageId.ToString());

        Assert.Equal("pl", (await h.ConversationAsync(s)).Language);
        Assert.Equal(ChatTemplates.LanguageSetFirst("pl"), h.Bot.Messages.Last().Text);
        await h.SayAsync(s, "/start", kind: InboundKinds.Command);
        Assert.Equal(ChatTemplates.Greeting("pl"), h.Bot.Messages.Last().Text);
    }

    [SkippableTheory]
    [InlineData("Українська", "uk")]
    [InlineData("English", "en")]
    [InlineData("Polski", "pl")]
    public async Task language_text_saves_choice_without_buttons(string text, string expected)
    {
        var (h, seed) = New(buttons: false);
        var s = await seed;
        await h.SayAsync(s, text);

        Assert.Equal(expected, (await h.ConversationAsync(s)).Language);
        Assert.Equal(ChatTemplates.LanguageSetFirst(expected), h.Bot.Messages.Last().Text);
    }

    [SkippableFact]
    public async Task language_choice_is_per_chat_and_survives_new_turns()
    {
        var (h, seed) = New();
        var s = await seed;
        await h.SayAsync(s, "Українська", chat: "100");
        await h.SayAsync(s, "/start", chat: "200", kind: InboundKinds.Command); // інший чат: ще питає мову

        Assert.Equal("uk", (await h.ConversationAsync(s, "100")).Language);
        Assert.Null((await h.ConversationAsync(s, "200")).Language);
        await h.SayAsync(s, "/help", chat: "100", kind: InboundKinds.Command);
        Assert.Equal("uk", (await h.ConversationAsync(s, "100")).Language);
    }

    [SkippableFact]
    public async Task bot_commands_menu_is_english_by_default_and_has_language()
    {
        Assert.Contains(TelegramAdapter.BotCommands, c => c.Command == "language");
        Assert.Equal("Book", TelegramAdapter.BotCommands.Single(c => c.Command == "book").Description);
        Assert.Equal("Записатися", TelegramAdapter.BotCommandsFor("uk").Single(c => c.Command == "book").Description);
        await Task.CompletedTask;
    }
}
