using System.Globalization;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Мова спілкування бота в чаті (<c>beauty_conversations.language</c>): <c>en</c> | <c>uk</c> | <c>pl</c>. Типова для нових чатів - англійська;
/// NULL у БД («ще не обирали») і будь-яке невідоме значення трактуються як типова.
/// </summary>
public static class ChatLanguages
{
    public const string En = "en";
    public const string Uk = "uk";
    public const string Pl = "pl";
    public const string Default = En;
    public static readonly IReadOnlyList<string> All = [En, Uk, Pl];

    public static bool IsSupported(string? code) => code is En or Uk or Pl;

    /// <summary>Значення з БД/запиту -> підтримуваний код; NULL, порожнє й невідоме -> <see cref="Default"/>.</summary>
    public static string Normalize(string? code)
    {
        var c = code?.Trim().ToLowerInvariant();
        return c switch { "uk" or "ua" => Uk, "pl" => Pl, "en" => En, _ => Default };
    }

    /// <summary>Назва мови її самої (для кнопок вибору й підтвердження).</summary>
    public static string NativeName(string lang) => Normalize(lang) switch { Uk => "Українська", Pl => "Polski", _ => "English" };

    /// <summary>Назва мови для інструкції моделі («відповідай мовою клієнта»).</summary>
    public static string PromptName(string lang) => Normalize(lang) switch { Uk => "Ukrainian", Pl => "Polish", _ => "English" };
}

/// <summary>
/// Локалізація дат, місяців, часу (12/24 год), цін і тривалості для текстів бота. Українська: 24-годинний час, «31.10», «900 ₴»;
/// англійська: 12-годинний час (AM/PM), «Oct 31», «₴900». Чиста логіка без доступу до БД.
/// </summary>
public static class ChatFormat
{
    private static readonly string[] WeekdaysUk = ["нд", "пн", "вт", "ср", "чт", "пт", "сб"];
    private static readonly string[] WeekdaysEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    private static readonly string[] MonthsUkGen =
        ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
    private static readonly string[] WeekdaysPl = ["nd", "pon", "wt", "śr", "czw", "pt", "sob"];
    private static readonly string[] MonthsPlGen =
        ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
    private static readonly string[] MonthsEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    private static bool IsUk(string lang) => ChatLanguages.Normalize(lang) == ChatLanguages.Uk;
    private static bool IsPl(string lang) => ChatLanguages.Normalize(lang) == ChatLanguages.Pl;
    /// <summary>uk і pl: 24-годинний час, числовий формат дати «31.10», кома в десяткових, «900 ₴» (en: 12-годинний, «Oct 31», «₴900»).</summary>
    private static bool Continental(string lang) => !ChatLanguages.Normalize(lang).Equals(ChatLanguages.En, StringComparison.Ordinal);

    /// <summary>«пт» / «Fri».</summary>
    public static string Weekday(string lang, DayOfWeek d) => (IsUk(lang) ? WeekdaysUk : IsPl(lang) ? WeekdaysPl : WeekdaysEn)[(int)d];

    /// <summary>Назва місяця: «жовтня» (родовий, після числа) / «Oct».</summary>
    public static string Month(string lang, int month) => (IsUk(lang) ? MonthsUkGen : IsPl(lang) ? MonthsPlGen : MonthsEn)[month - 1];

    /// <summary>«31.10» / «Oct 31».</summary>
    public static string ShortDate(string lang, DateTime d) => Continental(lang)
        ? d.ToString("dd.MM", CultureInfo.InvariantCulture)
        : $"{MonthsEn[d.Month - 1]} {d.Day}";

    /// <summary>«31.10.2026» / «Oct 31, 2026».</summary>
    public static string FullDate(string lang, DateTime d) => Continental(lang)
        ? d.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture)
        : $"{MonthsEn[d.Month - 1]} {d.Day}, {d.Year}";

    /// <summary>«14:30» / «2:30 PM».</summary>
    public static string Time(string lang, DateTime t) => Continental(lang)
        ? t.ToString("HH:mm", CultureInfo.InvariantCulture)
        : t.ToString("h:mm tt", CultureInfo.InvariantCulture);

    /// <summary>Тривалість: «45 хв» / «45 min».</summary>
    public static string Minutes(string lang, int minutes) => IsUk(lang) ? $"{minutes} хв" : $"{minutes} min";

    /// <summary>Дистанція в підписі кнопки: «1,2 км» / «1.2 km»; від 100 км - ціле число; менше 0,1 -> 0,1.</summary>
    public static string Distance(string lang, double km)
    {
        var unit = IsUk(lang) ? "км" : "km";
        if (km >= 100) return $"{Math.Round(km).ToString("0", CultureInfo.InvariantCulture)} {unit}";
        var v = Math.Round(Math.Max(0.1, km), 1).ToString("0.0", CultureInfo.InvariantCulture);
        return $"{(Continental(lang) ? v.Replace('.', ',') : v)} {unit}";
    }

    /// <summary>Число без зайвих нулів: «900», «900,5» (uk) / «900.5» (en).</summary>
    public static string Number(string lang, decimal v)
    {
        var s = v.ToString("0.##", CultureInfo.InvariantCulture);
        return Continental(lang) ? s.Replace('.', ',') : s;
    }

    /// <summary>
    /// Ціна: гривня (<c>грн</c>/<c>₴</c>/<c>UAH</c>) -> «900 ₴» (uk) / «₴900» (en); інша валюта -> «900 USD» в обох мовах.
    /// </summary>
    public static string Money(string lang, decimal amount, string? currencyLabel)
    {
        var n = Number(lang, amount);
        var cur = (currencyLabel ?? "").Trim();
        if (cur.Length == 0) return n;
        var uah = cur.Equals("грн", StringComparison.OrdinalIgnoreCase) || cur.Equals("грн.", StringComparison.OrdinalIgnoreCase)
            || cur == "₴" || cur.Equals("UAH", StringComparison.OrdinalIgnoreCase);
        if (!uah) return $"{n} {cur}";
        return Continental(lang) ? $"{n} ₴" : $"₴{n}";
    }
}
