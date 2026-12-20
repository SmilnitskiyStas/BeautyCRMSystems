using BeautyCrm.Infrastructure.AI.Beauty;
using BeautyCrm.Infrastructure.AI.Beauty.Conversations;
using BeautyCrm.Infrastructure.Data.Entities;
using BeautyCrm.Infrastructure.Integrations.Channels;
using BeautyCrm.Tests.Data;
using Microsoft.EntityFrameworkCore;

namespace BeautyCrm.Tests.Conversations;

/// <summary>/reminders і /settings (чат клієнта): меню нагадувань і read-only зведення без повного номера. Реальний PostgreSQL, fake Telegram.</summary>
public sealed class ChatSettingsCommandsTests : IClassFixture<PostgresRlsFixture>
{
    private const string FullPhone = "+380931234567";
    private readonly PostgresRlsFixture _db;
    public ChatSettingsCommandsTests(PostgresRlsFixture db) => _db = db;

    private static ChatAssistantOptions Roomy() => new()
    {
        Enabled = true, SweepMinAge = TimeSpan.Zero, MaxTemplateRepliesPerConversationPerMinute = 100, MaxTurnsPerConversationPerMinute = 100,
    };

    private async Task<(ChatHarness H, ChatSeed S, Guid Client)> NewAsync(bool marketing = false, string? phone = null, bool withClient = true,
        string? prefMethod = null, short[]? prefOffsets = null, string? consent = null)
    {
        var cfg = new Dictionary<string, string?> { ["ChatButtons:Enabled"] = "true", ["Marketing:Enabled"] = marketing ? "true" : "false" };
        var h = ChatHarness.Create(_db, Roomy(), extraConfig: cfg);
        var s = await h.SeedAsync();
        var conv = (await h.IngestAsync(s, "Привіт")).Conversation!.Value;
        await using var ctx = _db.CreateContext(s.TenantId);
        await ctx.Messages.Where(m => m.ConversationId == conv).ExecuteUpdateAsync(u => u.SetProperty(m => m.Status, "processed"));
        var clientId = Guid.Empty;
        if (withClient)
        {
            var c = new Client { FullName = "Анна", Phone = phone };
            ctx.Add(c);
            await ctx.SaveChangesAsync();
            clientId = c.Id;
            await ctx.Conversations.Where(x => x.Id == conv).ExecuteUpdateAsync(u => u.SetProperty(x => x.ClientId, (Guid?)c.Id));
            if (prefMethod is not null)
                ctx.Add(new ClientContactPreference
                {
                    ClientId = c.Id, Method = prefMethod, OffsetsMinutes = prefOffsets ?? [], Source = "chat", TelegramConversationId = conv,
                    CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
                });
            if (consent is not null)
                ctx.MarketingConsents.Add(new MarketingConsent
                {
                    TenantId = s.TenantId, ClientId = c.Id, Channel = "telegram", Level = consent, Source = "chat",
                    TextVersion = consent == "none" ? null : "mc-v1", CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
                });
            await ctx.SaveChangesAsync();
        }
        return (h, s, clientId);
    }

    private static async Task<string> CommandAsync(ChatHarness h, ChatSeed s, string text)
    {
        await h.SayAsync(s, text, kind: InboundKinds.Command);
        return h.Bot.Messages.Last().Text;
    }

    [SkippableFact]
    public async Task reminders_command_shows_the_same_menu_as_the_text_command()
    {
        var h = ChatHarness.Create(_db, Roomy(), extraConfig: new Dictionary<string, string?> { ["ChatButtons:Enabled"] = "true" });
        var s = await h.SeedAsync();
        await h.ShowSummaryAsync(s);
        await h.SayAsync(s, "Так");

        var viaText = await TextAsync(h, s, "нагадування");
        var viaCommand = await CommandAsync(h, s, "/reminders@BeautyBot");

        Assert.StartsWith("Найближчий візит:", viaCommand);
        Assert.Contains("Нагадати вам про візит?", viaCommand);
        Assert.Equal(viaText, viaCommand);
    }

    private static async Task<string> TextAsync(ChatHarness h, ChatSeed s, string text)
    {
        await h.SayAsync(s, text);
        return h.Bot.Messages.Last().Text;
    }

    [SkippableFact]
    public async Task reminders_command_without_appointments_says_so()
    {
        var (h, s, _) = await NewAsync();
        Assert.Equal(ChatTemplates.ReminderNoAppointments("uk"), await CommandAsync(h, s, "/reminders"));
    }

    [SkippableFact]
    public async Task settings_without_client_explains_the_first_booking()
    {
        var (h, s, _) = await NewAsync(withClient: false);
        Assert.Equal(ChatTemplates.SettingsNoClient("uk"), await CommandAsync(h, s, "/settings"));
    }

    [SkippableFact]
    public async Task settings_with_no_choice_and_no_phone_hides_marketing_when_it_is_off()
    {
        var (h, s, _) = await NewAsync(consent: "full");
        var text = await CommandAsync(h, s, "/settings");
        Assert.Contains("Нагадування: ще не обрано", text);
        Assert.Contains("Телефон: немає", text);
        Assert.Contains("/reminders", text);
        Assert.DoesNotContain("Акції", text);
        Assert.DoesNotContain("/marketing", text);
    }

    [SkippableFact]
    public async Task settings_shows_telegram_points_phone_mask_and_marketing_level_when_marketing_is_on()
    {
        var (h, s, _) = await NewAsync(marketing: true, phone: FullPhone, prefMethod: "telegram", prefOffsets: [1440, 120], consent: "selective");
        var text = await CommandAsync(h, s, "/settings");
        Assert.Contains("Нагадування: нагадаємо за 24 год і за 2 год у Telegram", text);
        Assert.Contains("Телефон: є (…67)", text);
        Assert.Contains("Акції та новини: лише акції на ваші послуги", text);
        Assert.Contains("/reminders", text);
        Assert.Contains("/marketing", text);
        Assert.DoesNotContain("1234567", text);
        Assert.DoesNotContain(FullPhone, text);
    }

    [SkippableFact]
    public async Task settings_shows_none_and_call_choices()
    {
        var none = await NewAsync(prefMethod: "none");
        Assert.Contains("Нагадування: нагадувань не буде", await CommandAsync(none.H, none.S, "/settings"));
        var call = await NewAsync(marketing: true, phone: FullPhone, prefMethod: "call", prefOffsets: [1440]);
        var text = await CommandAsync(call.H, call.S, "/settings");
        Assert.Contains("Нагадування: дзвінок адміністратора напередодні", text);
        Assert.Contains("Акції та новини: ви ще не обирали", text);
    }

    [SkippableFact]
    public async Task settings_does_not_leak_another_clients_data()
    {
        var other = await NewAsync(marketing: true, phone: "+380509998877", prefMethod: "call", prefOffsets: [1440], consent: "full");
        var mine = await NewAsync(marketing: true);
        var text = await CommandAsync(mine.H, mine.S, "/settings");
        Assert.Contains("Нагадування: ще не обрано", text);
        Assert.Contains("Телефон: немає", text);
        Assert.DoesNotContain("77", text);
        _ = other;
    }

    [SkippableFact]
    public async Task help_lists_reminders_and_settings_and_marketing_only_when_enabled()
    {
        var on = await NewAsync(marketing: true);
        var onText = await CommandAsync(on.H, on.S, "/help");
        Assert.Equal(ChatTemplates.HelpWithMarketing("uk"), onText);
        Assert.Contains("/reminders", onText);
        Assert.Contains("/settings", onText);
        Assert.Contains("/marketing", onText);

        var off = await NewAsync();
        var offText = await CommandAsync(off.H, off.S, "/help");
        Assert.Equal(ChatTemplates.Help("uk"), offText);
        Assert.Contains("/reminders", offText);
        Assert.Contains("/settings", offText);
        Assert.DoesNotContain("/marketing", offText);
    }
}
