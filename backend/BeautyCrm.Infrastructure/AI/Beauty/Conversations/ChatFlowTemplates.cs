using System.Globalization;
using BeautyCrm.Application.Features.BeautyChatFlow;
using BeautyCrm.Infrastructure.Integrations.Channels.Buttons;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Шаблони T-flow-* (§28.12, TASK-838): тексти кроків потоку запису кнопками формує лише КОД з даних БД, без LLM. Тексти - зі словників
/// <see cref="ChatStrings"/> за мовою чату. Назви з БД проходять ту саму санітизацію, що й підписи кнопок (<see cref="ChatKeyboardLayout.SanitizeLabel"/>):
/// жодних керівних символів і зайвих пробілів.
/// </summary>
public static class FlowTemplates
{
    private static string S(string? lang, string key) => ChatStrings.Get(lang, key);
    private static string F(string? lang, string key, params object?[] args) => ChatStrings.Format(lang, key, args);

    public static string NoServices(string? lang) => S(lang, "flow.no_services");
    public static string NoDays(string? lang) => S(lang, "flow.no_days");
    public static string Expired(string? lang) => S(lang, "flow.expired");
    public static string Cancelled(string? lang) => S(lang, "flow.cancelled");
    public static string Unavailable(string? lang) => S(lang, "flow.unavailable");
    public static string OtherTime(string? lang) => S(lang, "flow.other_time");
    public static string StartAgain(string? lang) => S(lang, "flow.start_again");

    // ---- геолокація (§28.9, §28.12): T-flow-geo-offer діє лише після юридичного gate (ADR-010 §7.3), ввімкнення - ChatFlow:GeoEnabled
    public static string GeoOffer(string? lang) => S(lang, "flow.geo_offer");
    public static string GeoDeclined(string? lang) => S(lang, "flow.geo_declined");
    public static string LocationRetry(string? lang) => S(lang, "flow.location_retry");
    public static string LocationUnused(string? lang) => S(lang, "flow.location_unused");
    public static string LocationNear(string? lang) => S(lang, "flow.location_near");
    /// <summary>Коротке повідомлення, що несе remove_keyboard перед пересортованим списком (Telegram: одна розмітка на повідомлення).</summary>
    public static string LocationThanks(string? lang) => S(lang, "flow.location_thanks");
    public static string GeoReset(string? lang) => S(lang, "flow.geo_reset");
    public static string AllLocationsLabel(string? lang) => S(lang, "flow.all_locations");

    /// <summary>Підпис збігається з «Усі заклади ➡» у БУДЬ-ЯКІЙ мові (збережена клавіатура могла бути створена до зміни мови).</summary>
    public static bool IsAllLocationsLabel(string? label) => label is not null && ChatStrings.AllLanguages("flow.all_locations").Contains(label);

    private static string N(string? s) => ChatKeyboardLayout.SanitizeLabel(s, 80);

    private static string Place(string name, string? address) =>
        string.IsNullOrWhiteSpace(address) ? $"«{N(name)}»" : $"«{N(name)}», {N(address)}";

    /// <summary>Рядки «Обрано: …» на початку повідомлення наступного кроку (автопропуск, §28.3).</summary>
    public static string ChosenLines(string? lang, IEnumerable<FlowChosen> chosen) =>
        string.Join("\n", chosen.Select(c => c.Kind == "specialist"
            ? F(lang, "flow.chosen_specialist", N(c.Name))
            : F(lang, "flow.chosen_location", Place(c.Name, c.Address))));

    public static string NoSlots(string? lang, string? specialist) =>
        F(lang, "flow.no_slots", string.IsNullOrWhiteSpace(specialist) ? S(lang, "flow.specialist_fallback") : N(specialist));

    /// <summary>Текст кроку: примітка, рядки «Обрано» і заголовок за кроком (без перелічення слотів — їх показують кнопки).</summary>
    public static string StepText(string? lang, FlowView v)
    {
        var parts = new List<string>();
        if (v.Notice == FlowNotices.Unavailable) parts.Add(Unavailable(lang));
        else if (v.Notice == FlowNotices.OtherTime) parts.Add(OtherTime(lang));
        else if (v.Notice == FlowNotices.GeoReset) parts.Add(GeoReset(lang));
        if (v.Chosen.Count > 0) parts.Add(ChosenLines(lang, v.Chosen));
        var n = v.Names;
        string head = v.Step switch
        {
            FlowSteps.Service => S(lang, "flow.head_service"),
            FlowSteps.Specialist => F(lang, "flow.head_specialist", N(n.Service)),
            FlowSteps.LastLocation => F(lang, "flow.head_last_location", Place(n.Location ?? "", n.Address)),
            FlowSteps.Location => LocationHead(lang, v),
            FlowSteps.Day => v.NoDays ? NoDays(lang) : S(lang, "flow.head_day"),
            _ => v.NoSlots ? NoSlots(lang, n.Specialist) : F(lang, "flow.head_time", N(n.Specialist), N(n.Location)),
        };
        parts.Add(head);
        return string.Join("\n", parts);
    }

    private static string LocationHead(string? lang, FlowView v)
    {
        var head = F(lang, "flow.head_location", N(v.Names.Specialist), N(v.Names.Service));
        var lines = v.Items.Where(i => i.Verb == FlowVerbs.Location)
            .Select(i => i.Label + (i.Address is { Length: > 0 } a ? " — " + N(a) : ""));
        return head + "\n" + string.Join("\n", lines.Select(l => "• " + l));
    }

    public static string NavLabel(string? lang, string nav, bool moreIsRestart) => nav switch
    {
        FlowNav.More => S(lang, moreIsRestart ? "flow.nav_restart" : "flow.nav_more"),
        FlowNav.Back => S(lang, "flow.nav_back"),
        FlowNav.Cancel => S(lang, "flow.nav_cancel"),
        FlowNav.OtherLocation => S(lang, "flow.nav_other_location"),
        FlowNav.OtherDay => S(lang, "flow.nav_other_day"),
        FlowNav.OtherSpecialist => S(lang, "flow.nav_other_specialist"),
        _ => "",
    };

    /// <summary>«1,2 км» / «1.2 km» (0,1; менше 0,1 → 0,1), від 100 км - ціле число. Лише для inline-відправки, у БД не потрапляє.</summary>
    public static string Distance(string? lang, double km) => ChatFormat.Distance(ChatLanguages.Normalize(lang), km);

    /// <summary>«Центр · 1,2 км» ≤ 32 кодових точки: назва скорочується, відстань лишається.</summary>
    public static string NearLabel(string? lang, string name, double? km)
    {
        if (km is null) return ChatKeyboardLayout.SanitizeLabel(name);
        var suffix = " · " + Distance(lang, km.Value);
        var room = ChatKeyboardLayout.MaxLabel - suffix.EnumerateRunes().Count();
        var shortName = ChatKeyboardLayout.SanitizeLabel(name, room);
        return shortName.Length == 0 ? Distance(lang, km.Value) : shortName + suffix;
    }

    /// <summary>«14:30» / «2:30 PM» (сьогодні) або «пт 14:30» / «Fri 2:30 PM» у зоні закладу.</summary>
    public static string SlotLabel(string? lang, DateTimeOffset at, string? timezone, DateTimeOffset now)
    {
        var l = ChatLanguages.Normalize(lang);
        var tz = Zone(timezone);
        var local = TimeZoneInfo.ConvertTime(at, tz);
        var today = TimeZoneInfo.ConvertTime(now, tz).Date;
        var time = ChatFormat.Time(l, local.DateTime);
        return local.Date == today ? time : $"{ChatFormat.Weekday(l, local.DayOfWeek)} {time}";
    }

    /// <summary>«пт 08.11» / «Fri Nov 8» для дати.</summary>
    public static string DayLabel(string? lang, DateOnly date)
    {
        var l = ChatLanguages.Normalize(lang);
        return $"{ChatFormat.Weekday(l, date.DayOfWeek)} {ChatFormat.ShortDate(l, date.ToDateTime(TimeOnly.MinValue))}";
    }

    private static TimeZoneInfo Zone(string? id)
    {
        try { return string.IsNullOrWhiteSpace(id) ? TimeZoneInfo.Utc : TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException) { return TimeZoneInfo.Utc; }
    }
}
