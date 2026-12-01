using System.Globalization;
using System.Text;
using BeautyCrm.Application.Features.BeautyBooking;
using BeautyCrm.Application.Features.BeautyReminders;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>
/// Шаблони відповідей коду (§21.8): без LLM і без токенів. Тексти беруться зі словників <see cref="ChatStrings"/> (en/uk) за мовою чату
/// (<see cref="ChatLanguages"/>); дати, час і ціни форматує <see cref="ChatFormat"/>. T-summary формує <see cref="ChatSummaryText"/>.
/// Дані запису в T-confirmed беруться з БД, а не з тексту моделі.
/// </summary>
public static class ChatTemplates
{
    private static string S(string? lang, string key) => ChatStrings.Get(lang, key);
    private static string F(string? lang, string key, params object?[] args) => ChatStrings.Format(lang, key, args);
    private static string L(string? lang) => ChatLanguages.Normalize(lang);

    public static string Greeting(string? lang) => S(lang, "greeting");
    /// <summary>T-unsupported / T-command (інша команда).</summary>
    public static string TextOnly(string? lang) => S(lang, "text_only");
    public static string Handoff(string? lang) => S(lang, "handoff");
    /// <summary>T-policy-check (§22.9): замість відповіді моделі, що суперечить фактам закладу або виходить за них (<see cref="PolicyClaimGuard"/>).</summary>
    public static string PolicyCheck(string? lang) => S(lang, "policy_check");
    public static string AiUnavailable(string? lang) => S(lang, "ai_unavailable");
    public static string RateLimited(string? lang) => S(lang, "rate_limited");
    public static string Fallback(string? lang) => S(lang, "fallback");
    /// <summary>Модель двічі не дала тексту (порожньо/лише службові дані): нейтральне прохання уточнити замість «не вдалося» (TASK-735).</summary>
    public static string Clarify(string? lang) => S(lang, "clarify");
    public static string Declined(string? lang) => S(lang, "declined");
    public static string Expired(string? lang) => S(lang, "expired");
    public static string SlotTaken(string? lang) => S(lang, "slot_taken");
    public static string PriceChanged(string? lang) => S(lang, "price_changed");
    public static string Limit(string? lang) => S(lang, "limit");
    public static string AlreadyConfirmed(string? lang) => S(lang, "already_confirmed");
    public static string InProgress(string? lang) => S(lang, "in_progress");
    /// <summary>Повторне «Так» на запис, який уже скасовано (L7).</summary>
    public static string AppointmentCancelled(string? lang) => S(lang, "appointment_cancelled");
    /// <summary>Нейтральна відповідь без LLM, коли ШІ тимчасово не може відповісти (ліміти нових розмов, повторні відкладення). Без handoff.</summary>
    public static string Busy(string? lang) => S(lang, "busy");
    /// <summary>Підсумок запису остаточно не доставлено: пропозиція втратила чинність, «Так» нічого не створить (M1).</summary>
    public static string SummaryNotDelivered(string? lang) => S(lang, "summary_not_delivered");
    /// <summary>Початок T-confirmed: за ним репліка шукається в БД, щоб відрізнити «підтвердження ще не надіслано» від повторного «Так».</summary>
    public static string ConfirmedHeader(string? lang) => S(lang, "confirmed_header");

    /// <summary>Тіло повідомлення починається із заголовка T-confirmed у БУДЬ-ЯКІЙ мові (чат міг змінити мову після підтвердження).</summary>
    public static bool IsConfirmedBody(string? body) =>
        body is not null && ChatStrings.AllLanguages("confirmed_header").Any(h => body.StartsWith(h, StringComparison.Ordinal));

    // ---- нагадування й команди (§22.7, TASK-740); без markdown ----

    public static string ReminderInvalid(string? lang) => S(lang, "reminder.invalid");
    public static string ReminderCallUnavailable(string? lang) => S(lang, "reminder.call_unavailable");
    public static string Stop(string? lang) => S(lang, "stop");
    public static string ReminderNoAppointments(string? lang) => S(lang, "reminder.no_appointments");
    public static string ReminderAppointmentInactive(string? lang) => S(lang, "reminder.appointment_inactive");

    private static string ChangeHint(string? lang) => S(lang, "reminder.change_hint");

    /// <summary>
    /// T-reminder-offer: меню з упорядкованого списку варіантів (нумерація 1-4); пункт «зателефонувати» - лише якщо він у списку.
    /// <paramref name="buttons"/> - під повідомленням є кнопки (TASK-753): перший рядок згадує кнопки, цифри лишаються запасним способом.
    /// </summary>
    public static string ReminderOffer(string? lang, IReadOnlyList<ReminderChoiceOption> options, bool buttons = false, CallOffer? offer = null)
    {
        var sb = new StringBuilder();
        sb.AppendLine(S(lang, buttons ? "reminder.offer.head_buttons" : "reminder.offer.head_text"));
        foreach (var o in options.Where(o => o.Choice.Method != ReminderMethods.Call))
            sb.AppendLine(F(lang, "reminder.offer.item", o.Number, OptionLabel(lang, o)));
        sb.Append(S(lang, "reminder.offer.multi"));
        if (options.Any(o => o.Choice.Method == ReminderMethods.Call))
            sb.Append('\n').Append(S(lang, "reminder.offer.call"));
        else if (offer == CallOffer.Cooldown)
            sb.Append('\n').Append(S(lang, "reminder.offer.cooldown"));
        return sb.ToString();
    }

    /// <summary>Підпис пункту меню нагадувань словами (у меню з цифрами) у мові чату; <see cref="ReminderChoiceOption.Label"/> - ключ словника.</summary>
    public static string OptionLabel(string? lang, ReminderChoiceOption o) => S(lang, o.Label);

    // ---- телефон для дзвінка (TASK-770, §25.6); без markdown ----

    /// <summary>
    /// T-phone-request. <paramref name="withAppointment"/> - питання про конкретний запис («щодо цього запису»), інакше «щодо ваших записів».
    /// <paramref name="buttons"/> - під повідомленням reply-клавіатура [📱 Поділитися контактом] / [Не треба]; без неї текстовий варіант.
    /// </summary>
    public static string PhoneRequest(string? lang, bool withAppointment, bool buttons) =>
        F(lang, buttons ? "phone.request_buttons" : "phone.request_text", S(lang, withAppointment ? "phone.scope_one" : "phone.scope_all"));

    /// <summary>T-phone-saved-call: номер збережено, дзвінок обрано.</summary>
    public static string PhoneSavedCall(string? lang, DateTimeOffset startsAt, string? timezone) =>
        F(lang, "phone.saved_call", LocalWhen(lang, startsAt, timezone));

    public static string PhoneSaved(string? lang) => S(lang, "phone.saved");
    public static string PhonePending(string? lang) => S(lang, "phone.pending");
    public static string PhoneForeign(string? lang) => S(lang, "phone.foreign");
    public static string PhoneInvalid(string? lang) => S(lang, "phone.invalid");
    public static string PhoneDeclined(string? lang) => S(lang, "phone.declined");
    /// <summary>T-reminder-call-unavailable за <c>ChatPhone:Enabled=true</c> (Зміна §22.7): пауза після відмови, явний обхід - «змінити номер».</summary>
    public static string ReminderCallUnavailablePhone(string? lang) => S(lang, "reminder.call_unavailable_phone");
    public static string ContactUnexpected(string? lang) => S(lang, "contact_unexpected");
    public static string CallDisabled(string? lang) => S(lang, "call_disabled");
    public static string PhoneNoClient(string? lang) => S(lang, "phone.no_client");

    /// <summary>Тіло вхідного повідомлення з номером після обробки (§25.5.2): номер не лишається в БД, inbox, історії LLM. Службове (для персоналу), не локалізується.</summary>
    public const string PhoneBodyRedacted = "[номер телефону]";

    /// <summary>T-reminder-set.</summary>
    public static string ReminderSet(string? lang, ReminderChoice choice) => choice.Method switch
    {
        ReminderMethods.Call => F(lang, "reminder.set_call", ChangeHint(lang)),
        ReminderMethods.None => F(lang, "reminder.set_none", ChangeHint(lang)),
        _ => F(lang, "reminder.set_telegram", OffsetsText(lang, choice.Offsets), ChangeHint(lang)),
    };

    /// <summary>Рядок про нагадування в T-confirmed, коли вподобання вже є (план запису з БД).</summary>
    public static string ReminderLine(string? lang, AppointmentRemindersDto? r)
    {
        var offsets = r?.OffsetsMinutes.Select(o => (short)o).ToArray() ?? [];
        return r?.Method switch
        {
            ReminderMethods.Call => F(lang, "reminder.set_call", ChangeHint(lang)),
            null or ReminderMethods.None => F(lang, "reminder.line_none", ChangeHint(lang)),
            _ when offsets.Length == 0 => F(lang, "reminder.line_none", ChangeHint(lang)),
            _ => F(lang, "reminder.line_telegram", OffsetsText(lang, offsets), ChangeHint(lang)),
        };
    }

    /// <summary>«за 24 год і за 2 год» / «24 h before and 2 h before»: від найвіддаленішої точки.</summary>
    public static string OffsetsText(string? lang, IReadOnlyList<short> offsets)
    {
        var parts = offsets.Distinct().OrderByDescending(o => o).Select(o => o switch
        {
            1440 => S(lang, "offset.24h"), 120 => S(lang, "offset.2h"), 60 => S(lang, "offset.1h"), _ => F(lang, "offset.min", o),
        }).ToList();
        return parts.Count <= 1 ? string.Concat(parts) : F(lang, "offset.join", string.Join(", ", parts.Take(parts.Count - 1)), parts[^1]);
    }

    /// <summary>«пт, 31.10 о 14:30» / «Fri, Oct 31 at 2:30 PM» у зоні закладу (як у нагадуваннях воркера).</summary>
    public static string LocalWhen(string? lang, DateTimeOffset at, string? timezone)
    {
        var local = ToLocal(at, timezone);
        var l = L(lang);
        return F(lang, "when.at", ChatFormat.Weekday(l, local.DayOfWeek), ChatFormat.ShortDate(l, local), ChatFormat.Time(l, local));
    }

    /// <summary>Меню для команди «нагадування»: заголовок про найближчий візит + T-reminder-offer.</summary>
    public static string ReminderOfferFor(string? lang, string serviceName, DateTimeOffset startsAt, string? timezone, IReadOnlyList<ReminderChoiceOption> options,
        bool buttons = false, CallOffer? offer = null)
    {
        var name = AiTextNormalizer.NeutralizeTags(AiTextNormalizer.Clean(serviceName)).Trim();
        return F(lang, "reminder.offer_for", name, LocalWhen(lang, startsAt, timezone), ReminderOffer(lang, options, buttons, offer));
    }

    // ---- кнопки й команди (TASK-753, §23.8); без markdown ----

    public static string OtherTime(string? lang) => S(lang, "other_time");
    public static string MyEmpty(string? lang) => S(lang, "my_empty");
    public static string MyListHeader(string? lang) => S(lang, "my_list_header");
    public static string CancelUnavailable(string? lang) => S(lang, "cancel_unavailable");
    public static string CancelLimit(string? lang) => S(lang, "cancel_limit");
    public static string RescheduleHandoff(string? lang) => S(lang, "reschedule_handoff");
    public static string ActionStale(string? lang) => S(lang, "action_stale");
    public static string ActionHandoff(string? lang) => S(lang, "action_handoff");
    public static string AppointmentInactive(string? lang) => S(lang, "appointment_inactive");
    public static string BookStart(string? lang) => S(lang, "book_start");
    public static string SlotsLine(string? lang) => S(lang, "slots_line");
    public static string SlotsIntro(string? lang) => S(lang, "slots_intro");
    public static string Help(string? lang) => S(lang, "help");
    /// <summary>T-help за увімкненого маркетингу (<c>Marketing:Enabled</c> + модуль): додає /marketing (§26.9.2). Інакше команда відповіла б T-text-only.</summary>
    public static string HelpWithMarketing(string? lang) => S(lang, "help_marketing");
    public static string SettingsNoClient(string? lang) => S(lang, "settings_no_client");

    /// <summary>Тіло T-book-start у БУДЬ-ЯКІЙ мові (межа епізоду діалогу, TASK-799).</summary>
    public static bool IsBookStartBody(string? body) => body is not null && ChatStrings.AllLanguages("book_start").Contains(body);

    /// <summary>Рівень згоди на маркетинг словами (спільно з T-marketing-menu і /settings).</summary>
    public static string MarketingLevelLabel(string? lang, string level, bool hasRow) => level switch
    {
        "full" => S(lang, "marketing.level.full"),
        "selective" => S(lang, "marketing.level.selective"),
        _ => S(lang, hasRow ? "marketing.level.none" : "marketing.level.unset"),
    };

    /// <summary>/settings: лише для клієнта розмови. Номер не показується: лише «є» і дві останні цифри. Мова чату показується завжди.</summary>
    public static string Settings(string? lang, string? method, IReadOnlyList<short> offsets, string? phone, (string Level, bool HasRow)? marketing)
    {
        var reminders = method switch
        {
            ReminderMethods.Call => S(lang, "settings.rem_call"),
            ReminderMethods.Telegram when offsets.Count > 0 => F(lang, "settings.rem_telegram", OffsetsText(lang, offsets)),
            null => S(lang, "settings.rem_unset"),
            _ => S(lang, "settings.rem_none"),
        };
        var digits = new string((phone ?? "").Where(char.IsAsciiDigit).ToArray());
        var phoneLine = string.IsNullOrWhiteSpace(phone) ? S(lang, "settings.phone_none")
            : digits.Length >= 4 ? F(lang, "settings.phone_has_last", digits[^2..]) : S(lang, "settings.phone_has");
        var sb = new StringBuilder(S(lang, "settings.head")).Append('\n')
            .Append(F(lang, "settings.reminders", reminders)).Append('\n')
            .Append(F(lang, "settings.phone", phoneLine));
        if (marketing is { } m) sb.Append('\n').Append(F(lang, "settings.marketing", MarketingLevelLabel(lang, m.Level, m.HasRow)));
        sb.Append('\n').Append(F(lang, "settings.language", ChatLanguages.NativeName(L(lang))));
        sb.Append('\n').Append(S(lang, marketing is not null ? "settings.hint_marketing" : "settings.hint"));
        return sb.ToString();
    }

    /// <summary>T-my-list: нумерований перелік найближчих записів (дані з БД, назви знешкоджено).</summary>
    public static string MyList(string? lang, IReadOnlyList<(DateTimeOffset StartsAt, string Timezone, string Service, string Specialist, string Location)> items)
    {
        var sb = new StringBuilder(MyListHeader(lang));
        for (var i = 0; i < items.Count; i++)
        {
            var it = items[i];
            sb.Append($"\n{i + 1}. {LocalWhen(lang, it.StartsAt, it.Timezone)} — {Clean(it.Service)}, {Clean(it.Specialist)}, {Clean(it.Location)}");
        }
        return sb.ToString();
    }

    /// <summary>T-cancel-confirm: екран підтвердження зі рядком політики (текст політики формує <c>ClientChatAppointments</c> за <c>CancellationPolicy</c>).</summary>
    public static string CancelConfirm(string? lang, string service, string specialist, string location, DateTimeOffset startsAt, string timezone, string policyText) =>
        F(lang, "cancel_confirm", Clean(service), Clean(specialist), LocalWhen(lang, startsAt, timezone), Clean(location), policyText);

    public static string Cancelled(string? lang, DateTimeOffset startsAt, string timezone) => F(lang, "cancelled", LocalWhen(lang, startsAt, timezone));

    /// <summary>Тіло T-cancelled у БУДЬ-ЯКІЙ мові (для межі епізоду діалогу, TASK-799).</summary>
    public static bool IsCancelledBody(string body) =>
        ChatLanguages.All.Any(l => body.StartsWith(S(l, "cancelled_prefix"), StringComparison.Ordinal) && body.Contains(S(l, "cancelled_marker"), StringComparison.Ordinal));

    public static string CancelKept(string? lang, DateTimeOffset startsAt, string timezone) => F(lang, "cancel_kept", LocalWhen(lang, startsAt, timezone));

    public static string AttendOk(string? lang, DateTimeOffset startsAt, string timezone) => F(lang, "attend_ok", LocalWhen(lang, startsAt, timezone));

    // ---- мова спілкування ----

    /// <summary>Запрошення обрати мову (кнопки EN/UK під повідомленням). Двомовний, бо клієнт може не розуміти поточну мову.</summary>
    public static string LanguageChoose(string? lang) =>
        $"{S(ChatLanguages.En, "language.choose")} / {S(ChatLanguages.Uk, "language.choose")}\n" + F(lang, "language.current", ChatLanguages.NativeName(L(lang)));

    /// <summary>Перший /start (мову ще не обирали): двомовне запрошення обрати мову, без рядка «Current».</summary>
    public static string LanguageFirst(bool buttons) =>
        S(ChatLanguages.En, "language.welcome") + "\n" + S(ChatLanguages.Uk, "language.welcome")
        + (buttons ? "" : "\n" + S(ChatLanguages.En, "language.text_hint"));

    /// <summary>Перший вибір мови: підтвердження + привітання вже обраною мовою.</summary>
    public static string LanguageSetFirst(string? newLang) => S(newLang, "language.set") + "\n\n" + Greeting(newLang);

    /// <summary>Те саме без кнопок (канал без клавіатур): підказка текстом.</summary>
    public static string LanguageChooseText(string? lang) => LanguageChoose(lang) + "\n" + S(lang, "language.text_hint");

    /// <summary>Підтвердження вибору мови - уже НОВОЮ мовою.</summary>
    public static string LanguageSet(string? newLang) => S(newLang, "language.set");

    // ---- маркетинг і купони (TASK-782, §26.10); без markdown. Тексти згоди й відписки діють лише після юридичного gate (ADR-015 §8.1) ----

    /// <summary>T-stop за <c>Marketing:Enabled=true</c> (Зміна §22.7, §26.10): «Стоп» вимикає і нагадування, і акції. Інакше діє <see cref="Stop"/>.</summary>
    public static string StopMarketing(string? lang) => S(lang, "stop_marketing");
    public static string MarketingOffer(string? lang) => S(lang, "marketing.offer");
    public static string MarketingNoClient(string? lang) => S(lang, "marketing.no_client");
    public static string MarketingOff(string? lang) => S(lang, "marketing.off");

    /// <summary>T-marketing-menu: поточний рівень (<c>full|selective|none</c>, <paramref name="hasRow"/>=false - клієнт ще не обирав) + запрошення обрати.</summary>
    public static string MarketingMenu(string? lang, string level, bool hasRow, bool buttons) =>
        F(lang, buttons ? "marketing.menu_buttons" : "marketing.menu_text", MarketingLevelLabel(lang, level, hasRow));

    /// <summary>T-marketing-set-{full|selective|none}.</summary>
    public static string MarketingSet(string? lang, string level) => level switch
    {
        "full" => F(lang, "marketing.set_full", S(lang, "marketing.rules")),
        "selective" => F(lang, "marketing.set_selective", S(lang, "marketing.rules")),
        _ => MarketingOff(lang),
    };

    public static string CampaignBookStart(string? lang, string discount, string services, string until) =>
        F(lang, "campaign.book_start", discount, services, until);

    public static string CouponApplied(string? lang, string discount, string services, string until) =>
        F(lang, "coupon.applied", discount, services, until);

    public static string CouponInvalid(string? lang) => S(lang, "coupon.invalid");
    public static string CouponLocked(string? lang) => S(lang, "coupon.locked");
    public static string CouponUnavailable(string? lang) => S(lang, "coupon.unavailable");
    public static string CouponNotBetterLine(string? lang) => S(lang, "coupon.not_better");
    public static string CouponNotApplicableLine(string? lang) => S(lang, "coupon.not_applicable");

    /// <summary>«15%» / «100 ₴» (uk) / «₴100» (en).</summary>
    public static string DiscountText(string? lang, string discountType, decimal value, string currencyLabel) =>
        discountType == "percent" ? $"{ChatFormat.Number(L(lang), value)}%" : ChatFormat.Money(L(lang), value, currencyLabel);

    /// <summary>≤ 3 назви, далі «та ще N»; порожньо (акція без обмеження послуг) - «усі послуги».</summary>
    public static string ServicesText(string? lang, IReadOnlyList<string> names)
    {
        if (names.Count == 0) return S(lang, "services.all");
        var shown = string.Join(", ", names.Take(3).Select(Clean));
        return names.Count > 3 ? F(lang, "services.more", shown, names.Count - 3) : shown;
    }

    /// <summary>Дата у зоні закладу; кінець виключний, тож показується день за мить до нього.</summary>
    public static string UntilDate(string? lang, DateTimeOffset exclusiveEnd, string? timezone) =>
        ChatFormat.FullDate(L(lang), ToLocal(exclusiveEnd.AddSeconds(-1), timezone));

    /// <summary>«пт 31.10 14:30» / «Fri Oct 31 2:30 PM» для підпису кнопки.</summary>
    public static string ShortWhen(string? lang, DateTimeOffset at, string? timezone)
    {
        var local = ToLocal(at, timezone);
        var l = L(lang);
        return F(lang, "when.short", ChatFormat.Weekday(l, local.DayOfWeek), ChatFormat.ShortDate(l, local), ChatFormat.Time(l, local));
    }

    private static string Clean(string? v) => AiTextNormalizer.NeutralizeTags(AiTextNormalizer.Clean(v)).Trim();

    /// <summary>Значення «Ціна: …»: «900 ₴» або «1000 ₴ → 900 ₴» за акції.</summary>
    public static string PriceText(string? lang, decimal original, decimal final, bool discounted, string currencyLabel) =>
        discounted
            ? $"{ChatFormat.Money(L(lang), original, currencyLabel)} → {ChatFormat.Money(L(lang), final, currencyLabel)}"
            : ChatFormat.Money(L(lang), final, currencyLabel);

    /// <summary>T-confirmed: дані запису з БД (назви й час - з рядка запису, час у зоні закладу).</summary>
    /// <param name="buttons">Під повідомленням є кнопки (TASK-753): останній рядок вказує на кнопку/команду замість «напишіть сюди».</param>
    public static string Confirmed(string? lang, AppointmentDto a, string currencyLabel, bool buttons = false)
    {
        string C(string? v) => AiTextNormalizer.NeutralizeTags(AiTextNormalizer.Clean(v)).Trim();
        var l = L(lang);
        var local = ToLocal(a.StartsAt, a.Timezone);
        var discounted = (a.PriceFinal ?? 0m) < (a.PriceOriginal ?? 0m) || a.PromotionId is not null;
        var price = PriceText(lang, a.PriceOriginal ?? 0m, a.PriceFinal ?? 0m, discounted, currencyLabel);
        var sb = new StringBuilder();
        sb.AppendLine(ConfirmedHeader(lang));
        sb.AppendLine(F(lang, "record.service", C(a.ServiceName)));
        sb.AppendLine(F(lang, "record.specialist", C(a.SpecialistName)));
        sb.AppendLine(F(lang, "record.location", C(a.LocationName)));
        var wd = ChatFormat.Weekday(l, local.DayOfWeek);
        var date = ChatFormat.ShortDate(l, local);
        var time = ChatFormat.Time(l, local);
        sb.AppendLine(string.IsNullOrWhiteSpace(a.Timezone) ? F(lang, "record.datetime", wd, date, time) : F(lang, "record.datetime_tz", wd, date, time, C(a.Timezone)));
        sb.AppendLine(F(lang, "record.duration", ChatFormat.Minutes(l, a.DurationMinutes)));
        sb.AppendLine(F(lang, "record.price", price));
        sb.AppendLine(S(lang, "record.payment"));
        sb.Append(S(lang, buttons ? "confirmed.footer_buttons" : "confirmed.footer_text"));
        return sb.ToString();
    }

    private static DateTime ToLocal(DateTimeOffset at, string? timezone)
    {
        try
        {
            return string.IsNullOrWhiteSpace(timezone) ? at.UtcDateTime : TimeZoneInfo.ConvertTime(at, TimeZoneInfo.FindSystemTimeZoneById(timezone)).DateTime;
        }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return at.UtcDateTime;
        }
    }
}

/// <summary>
/// Детермінована перевірка відповіді клієнта на підсумок запису (§21.6 крок (в)). LLM не бере участі.
/// Українські й англійські відповіді розпізнаються незалежно від мови чату: клієнт може відповісти іншою, ніж обрана.
/// </summary>
public static class ChatConfirmationText
{
    private static readonly HashSet<string> Yes = new(StringComparer.Ordinal) { "так", "так підтверджую", "підтверджую", "yes", "да", "yes book", "yes confirm", "confirm", "ok" };
    private static readonly HashSet<string> No = new(StringComparer.Ordinal) { "ні", "нет", "no", "не треба", "скасувати", "no thanks", "cancel", "no need" };

    /// <summary>lowercase, без пунктуації, символів, емодзі й повторних пробілів. Цифри й літери зберігаються («так, але о 15:00» не стає «так»).</summary>
    public static string Normalize(string? text)
    {
        var s = AiTextNormalizer.Clean(text).ToLowerInvariant();
        var sb = new StringBuilder(s.Length);
        var space = true;
        foreach (var rune in s.EnumerateRunes())
        {
            if (Rune.IsLetterOrDigit(rune)) { sb.Append(rune.ToString()); space = false; }
            else if (Rune.GetUnicodeCategory(rune) is UnicodeCategory.NonSpacingMark or UnicodeCategory.Format) continue;
            else if (!space) { sb.Append(' '); space = true; }
        }
        return sb.ToString().Trim();
    }

    public static bool IsYes(string? text) => Yes.Contains(Normalize(text));
    public static bool IsNo(string? text) => No.Contains(Normalize(text));
}
