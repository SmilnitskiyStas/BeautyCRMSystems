namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Розбір текстового вибору мови без LLM (<see cref="ChatConfirmationText.Normalize"/>, точний збіг): «English» / «Українська» / «Polski» змінюють мову чату,
/// «language» / «мова» показують вибір. Інші фрази (в тому числі речення, де згадано мову) вибором не є.
/// </summary>
public static class ChatLanguageParser
{
    private static readonly HashSet<string> English = new(StringComparer.Ordinal)
        { "english", "in english", "eng", "en", "англійська", "англійською", "по англійськи", "англійська мова", "angielski", "po angielsku" };
    private static readonly HashSet<string> Ukrainian = new(StringComparer.Ordinal)
        { "українська", "українською", "ukrainian", "in ukrainian", "ukr", "uk", "укр", "по українськи", "українська мова", "ukraїnska", "ukraiński", "po ukraińsku" };
    private static readonly HashSet<string> Polish = new(StringComparer.Ordinal)
        { "polski", "polska", "po polsku", "polish", "in polish", "pl", "polski język", "польська", "польською", "польська мова", "по польськи" };
    private static readonly HashSet<string> Menu = new(StringComparer.Ordinal)
        { "language", "мова", "змінити мову", "change language", "choose language", "обрати мову", "język", "zmień język", "wybierz język" };

    /// <returns><see cref="ChatLanguages.En"/> / <see cref="ChatLanguages.Uk"/> або null - текст не є вибором мови.</returns>
    public static string? Parse(string? body)
    {
        var s = ChatConfirmationText.Normalize(body);
        return English.Contains(s) ? ChatLanguages.En : Ukrainian.Contains(s) ? ChatLanguages.Uk : Polish.Contains(s) ? ChatLanguages.Pl : null;
    }

    public static bool IsMenuText(string? body) => Menu.Contains(ChatConfirmationText.Normalize(body));
}
