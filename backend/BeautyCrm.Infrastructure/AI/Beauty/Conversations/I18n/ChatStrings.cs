using System.Globalization;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Словники текстів бота: <see cref="Uk"/> і <see cref="En"/> мають однаковий набір ключів (перевіряє тест повноти). Плейсхолдери - <c>{0}</c>, <c>{1}</c>…
/// (однакові в обох мовах). Тексти без markdown. Нові тексти додаються ТІЛЬКИ парою: ключ у <c>ChatStrings.Uk.cs</c> і <c>ChatStrings.En.cs</c>.
/// </summary>
public static partial class ChatStrings
{
    /// <summary>Текст за ключем у мові <paramref name="lang"/> (нормалізується; невідома -> типова). Відсутній ключ - помилка програміста.</summary>
    public static string Get(string? lang, string key)
    {
        var dict = ChatLanguages.Normalize(lang) switch { ChatLanguages.Uk => Uk, ChatLanguages.Pl => Pl, _ => En };
        return dict.TryGetValue(key, out var v) ? v : throw new KeyNotFoundException($"Chat string '{key}' is missing for '{lang}'.");
    }

    /// <summary>Текст за ключем із підстановкою {0}, {1}… (invariant culture: форматування чисел/дат робить <see cref="ChatFormat"/>).</summary>
    public static string Format(string? lang, string key, params object?[] args) =>
        string.Format(CultureInfo.InvariantCulture, Get(lang, key), args);

    /// <summary>Усі мови, у яких текст за ключем збігається (для розпізнавання шаблонів у історії розмови).</summary>
    public static IEnumerable<string> AllLanguages(string key) => ChatLanguages.All.Select(l => Get(l, key));
}
