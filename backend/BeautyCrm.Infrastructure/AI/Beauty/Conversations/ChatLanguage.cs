using System.Globalization;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Мова спілкування бота в чаті (<c>beauty_conversations.language</c>): <c>en</c> | <c>uk</c>. Типова для нових чатів - англійська;
/// NULL у БД («ще не обирали») і будь-яке невідоме значення трактуються як типова.
/// </summary>
public static class ChatLanguages
{
    public const string En = "en";
    public const string Uk = "uk";
    public const string Default = En;
    public static readonly IReadOnlyList<string> All = [En, Uk];

    public static bool IsSupported(string? code) => code is En or Uk;

    /// <summary>Значення з БД/запиту -> підтримуваний код; NULL, порожнє й невідоме -> <see cref="Default"/>.</summary>
    public static string Normalize(string? code)
    {
        var c = code?.Trim().ToLowerInvariant();
        return c is "uk" or "ua" ? Uk : c is "en" ? En : Default;
    }

    /// <summary>Назва мови її самої (для кнопок вибору й підтвердження).</summary>
    public static string NativeName(string lang) => Normalize(lang) == Uk ? "Українська" : "English";

    /// <summary>Назва мови для інструкції моделі («відповідай мовою клієнта»).</summary>
    public static string PromptName(string lang) => Normalize(lang) == Uk ? "Ukrainian" : "English";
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
    private static readonly string[] MonthsEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    private static bool IsUk(string lang) => ChatLanguages.Normalize(lang) == ChatLanguages.Uk;

    /// <summary>«пт» / «Fri».</summary>
    public static string Weekday(string lang, DayOfWeek d) => (IsUk(lang) ? WeekdaysUk : WeekdaysEn)[(int)d];

    /// <summary>Назва місяця: «жовтня» (родовий, після числа) / «Oct».</summary>
    public static string Month(string lang, int month) => (IsUk(lang) ? MonthsUkGen : MonthsEn)[month - 1];

    /// <summary>«31.10» / «Oct 31».</summary>
    public static string ShortDate(string lang, DateTime d) => IsUk(lang)
        ? d.ToString("dd.MM", CultureInfo.InvariantCulture)
        : $"{MonthsEn[d.Month - 1]} {d.Day}";

    /// <summary>«31.10.2026» / «Oct 31, 2026».</summary>
    public static string FullDate(string lang, DateTime d) => IsUk(lang)
        ? d.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture)
        : $"{MonthsEn[d.Month - 1]} {d.Day}, {d.Year}";

    /// <summary>«14:30» / «2:30 PM».</summary>
    public static string Time(string lang, DateTime t) => IsUk(lang)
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
        return $"{(IsUk(lang) ? v.Replace('.', ',') : v)} {unit}";
    }

    /// <summary>Число без зайвих нулів: «900», «900,5» (uk) / «900.5» (en).</summary>
    public static string Number(string lang, decimal v)
    {
        var s = v.ToString("0.##", CultureInfo.InvariantCulture);
        return IsUk(lang) ? s.Replace('.', ',') : s;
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
        return IsUk(lang) ? $"{n} ₴" : $"₴{n}";
    }
}
