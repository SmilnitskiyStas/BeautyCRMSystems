namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Розбір текстового вибору мови без LLM (<see cref="ChatConfirmationText.Normalize"/>, точний збіг): «English» / «Українська» змінюють мову чату,
/// «language» / «мова» показують вибір. Інші фрази (в тому числі речення, де згадано мову) вибором не є.
/// </summary>
public static class ChatLanguageParser
{
    private static readonly HashSet<string> English = new(StringComparer.Ordinal)
        { "english", "in english", "eng", "en", "англійська", "англійською", "по англійськи", "англійська мова" };
    private static readonly HashSet<string> Ukrainian = new(StringComparer.Ordinal)
        { "українська", "українською", "ukrainian", "in ukrainian", "ukr", "uk", "укр", "по українськи", "українська мова", "ukraїnska" };
    private static readonly HashSet<string> Menu = new(StringComparer.Ordinal)
        { "language", "мова", "змінити мову", "change language", "choose language", "обрати мову" };

    /// <returns><see cref="ChatLanguages.En"/> / <see cref="ChatLanguages.Uk"/> або null - текст не є вибором мови.</returns>
    public static string? Parse(string? body)
    {
        var s = ChatConfirmationText.Normalize(body);
        return English.Contains(s) ? ChatLanguages.En : Ukrainian.Contains(s) ? ChatLanguages.Uk : null;
    }

    public static bool IsMenuText(string? body) => Menu.Contains(ChatConfirmationText.Normalize(body));
}
