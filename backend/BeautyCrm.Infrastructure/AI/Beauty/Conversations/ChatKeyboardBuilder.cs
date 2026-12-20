using BeautyCrm.Application.Features.BeautyChatFlow;
using BeautyCrm.Application.Features.BeautyReminders;
using BeautyCrm.Infrastructure.Integrations.Channels.Buttons;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

/// <summary>Кнопка плану: підпис, verb і (для станових verb з індексом) позиція опції в <see cref="KeyboardPlan.Options"/>.</summary>
public sealed record PlannedButton(string Label, string Verb, int? Option = null);

/// <summary>
/// План клавіатури (TASK-753, §23.8): що показати, до створення токена. Токен з'являється після створення рядка
/// `beauty_chat_keyboards` (<see cref="ChatKeyboardService.CreateAsync"/>); тоді <see cref="Render"/> дає розкладку для `actions`.
/// <see cref="Kind"/> = null - лише безстанові кнопки (`i:*`), рядка в БД немає (вони дійсні завжди, як команда).
/// </summary>
public sealed record KeyboardPlan(
    string? Kind, IReadOnlyList<KeyboardOption> Options, IReadOnlyList<IReadOnlyList<PlannedButton>> Rows,
    Guid? ProposalId = null, Guid? AppointmentId = null, DateTimeOffset? ExpiresAt = null, int MaxPerRow = 3)
{
    /// <summary>Крок потоку запису (flow_*): потік і його версія, до яких прив'язується клавіатура (§28.5).</summary>
    public Guid? FlowId { get; init; }
    public int? FlowVersion { get; init; }

    /// <summary>
    /// Розкладка ЛИШЕ для inline-відправки (§28.9: заклади за відстанню, підписи з відстанню). Не зберігається в <c>actions</c>; кнопки
    /// посилаються на ті самі <see cref="Options"/> і токен, що збережена версія. Null - немає.
    /// </summary>
    public IReadOnlyList<IReadOnlyList<PlannedButton>>? InlineRows { get; init; }

    public IReadOnlyList<IReadOnlyList<ActionButton>> RenderInline(CreatedKeyboard? keyboard) =>
        (InlineRows ?? []).Select(row => (IReadOnlyList<ActionButton>)row.Select(b => new ActionButton(b.Label, DataOf(b, keyboard))).ToList()).ToList();

    public bool IsStateless => Kind is null;

    /// <summary>Розкладка з `callback_data` (для станових - з токеном створеної клавіатури).</summary>
    public IReadOnlyList<IReadOnlyList<ActionButton>> Render(CreatedKeyboard? keyboard) =>
        Rows.Select(row => (IReadOnlyList<ActionButton>)row.Select(b => new ActionButton(b.Label, DataOf(b, keyboard))).ToList()).ToList();

    private string DataOf(PlannedButton b, CreatedKeyboard? kb) =>
        ButtonVerbs.Stateless.Contains(b.Verb)
            ? CallbackAddress.Build(b.Verb, null)
            : kb!.Data(b.Verb, ButtonVerbs.NeedsIndex(Kind ?? "", b.Verb) ? b.Option : null);

    /// <summary>Розкладка валідна за §23.8 (≤ 10 кнопок, ≤ MaxPerRow у рядку, ≤ 6 рядків, підпис ≤ 32, callback_data ≤ 64 байти)? Перевірка на пробному токені.</summary>
    public bool IsValid()
    {
        if (Rows.Count == 0) return false;
        if (!IsStateless && (Options.Count is 0 or > ChatKeyboardLayout.MaxButtons)) return false;
        var probe = new CreatedKeyboard(Guid.Empty, new string('A', 22), DateTimeOffset.MaxValue, []);
        foreach (var b in Rows.SelectMany(r => r))
        {
            if (!IsStateless && !ButtonVerbs.Stateless.Contains(b.Verb))
            {
                if (!ButtonVerbs.AllowedFor(Kind!, b.Verb)) return false;
                if (ButtonVerbs.NeedsIndex(Kind!, b.Verb) && (b.Option is not { } i || i < 0 || i >= Options.Count || i > 9)) return false;
            }
            else if (IsStateless && !ButtonVerbs.Stateless.Contains(b.Verb)) return false;
        }
        if (InlineRows is not null)
        {
            foreach (var b in InlineRows.SelectMany(r => r))
                if (ButtonVerbs.NeedsIndex(Kind ?? "", b.Verb) && (b.Option is not { } i || i < 0 || i >= Options.Count || i > 9)) return false;
            if (ChatKeyboardLayout.Validate(RenderInline(probe), MaxPerRow) is not null) return false;
        }
        return ChatKeyboardLayout.Validate(Render(probe), MaxPerRow) is null;
    }
}

/// <summary>Підписи безстанових кнопок: і для кнопок (мовою чату), і для тіла вхідного callback в inbox (`"[кнопка] …"`, для персоналу - українською).</summary>
public static class StatelessLabels
{
    public static string Book(string? lang) => ChatStrings.Get(lang, "btn.book");
    public static string My(string? lang) => ChatStrings.Get(lang, "btn.my");
    public static string Human(string? lang) => ChatStrings.Get(lang, "btn.human");
    public static string HumanLong(string? lang) => ChatStrings.Get(lang, "btn.human_long");
    public static string Phone(string? lang) => ChatStrings.Get(lang, "btn.phone");

    /// <summary>Підпис натиснутої безстанової кнопки без емодзі (inbox: «Клієнт натиснув: Записатися»). Для персоналу, тому завжди українською.</summary>
    public static string BodyLabel(string verb) => verb switch
    {
        ButtonVerbs.Book => "Записатися",
        ButtonVerbs.My => "Мої записи",
        ButtonVerbs.Help => "Допомога",
        ButtonVerbs.Human => "Передати адміністратору",
        ButtonVerbs.Stop => "Не нагадувати",
        ButtonVerbs.Phone => "Змінити спосіб",
        ButtonVerbs.MarketingMenu => "Новини й акції",
        ButtonVerbs.MarketingOff => "Не надсилати акції",
        ButtonVerbs.LangEn => "English",
        ButtonVerbs.LangUk => "Українська",
        ButtonVerbs.LangPl => "Polski",
        _ => "",
    };
}

/// <summary>
/// Конструктор клавіатур (TASK-753, §23.6, §23.8, ADR-013 §2.5): розкладки формує лише КОД зі структурованих даних (підсумок, слоти з
/// find_slots, меню нагадувань, записи клієнта). Модель не бачить токенів і не має tool для кнопок. Чиста логіка без доступу до БД:
/// створення рядка в БД і токен - <see cref="ChatKeyboardService"/>.
/// </summary>
public sealed class ChatKeyboardBuilder(ChatButtonsOptions opts)
{
    private const int MaxListAppointments = 4; // 4 × (скасувати + змінити час) + «Записатися» = 9 кнопок (≤ 10)

    /// <summary>[✅ Так, записатися] [Ні] / [🕐 Інший час].</summary>
    public KeyboardPlan BookingConfirm(string? lang, Guid proposalId)
    {
        string yes = ChatStrings.Get(lang, "btn.confirm_booking"), no = ChatStrings.Get(lang, "btn.no"), other = ChatStrings.Get(lang, "btn.other_time");
        return new(
            KeyboardKinds.BookingConfirm,
            [new(ButtonVerbs.ConfirmBooking, yes), new(ButtonVerbs.DeclineBooking, no), new(ButtonVerbs.OtherTime, other)],
            [
                [new(yes, ButtonVerbs.ConfirmBooking), new(no, ButtonVerbs.DeclineBooking)],
                [new(other, ButtonVerbs.OtherTime)],
            ],
            ProposalId: proposalId);
    }

    /// <summary>
    /// `slot_pick` із ≤ SlotButtons слотів (§23.6): з бажаним часом - найближчі до нього, інакше перші за часом. Підпис «14:30» (сьогодні) або «пт 14:30»;
    /// кілька майстрів - «14:30 · Олена», по 2 у рядку (інакше по 3). Null - слотів немає.
    /// </summary>
    public KeyboardPlan? SlotPick(string? lang, ChatOfferedSlots? offered, IReadOnlyDictionary<Guid, string> specialistNames, DateTimeOffset now)
    {
        if (offered?.Slots is not { Count: > 0 } all || offered.LocationId is not { } loc || offered.ServiceId is not { } svc) return null;
        var n = Math.Clamp(opts.SlotButtons, 1, 8);
        static int Minutes(DateTimeOffset t) => t.Hour * 60 + t.Minute;
        var picked = (offered.PreferredTime is { } pt
                ? all.OrderBy(s => Math.Abs(Minutes(s.StartsAt) - (pt.Hour * 60 + pt.Minute))).ThenBy(s => s.StartsAt).ThenBy(s => s.SpecialistId).Take(n)
                : all.OrderBy(s => s.StartsAt).ThenBy(s => s.SpecialistId).Take(n))
            .OrderBy(s => s.StartsAt).ThenBy(s => s.SpecialistId).ToList();
        var named = picked.Select(s => s.SpecialistId).Distinct().Count() > 1;
        var today = ToLocalDate(now, offered.Timezone);

        var options = new List<KeyboardOption>();
        var buttons = new List<PlannedButton>();
        foreach (var s in picked)
        {
            var label = FlowTemplates.SlotLabel(lang, s.StartsAt, offered.Timezone, now);
            if (named && specialistNames.TryGetValue(s.SpecialistId, out var name))
            {
                var room = ChatKeyboardLayout.MaxLabel - label.Length - 3;
                var shortName = room >= 3 ? ChatKeyboardLayout.SanitizeLabel(name, room) : "";
                if (shortName.Length > 0) label = $"{label} · {shortName}";
            }
            buttons.Add(new PlannedButton(label, ButtonVerbs.SlotPick, options.Count));
            options.Add(new KeyboardOption(ButtonVerbs.SlotPick, label, loc, svc, s.SpecialistId, s.StartsAt));
        }
        var perRow = named ? 2 : 3;
        var rows = buttons.Chunk(perRow).Select(c => (IReadOnlyList<PlannedButton>)c.ToList()).ToList();
        return new KeyboardPlan(KeyboardKinds.SlotPick, options, rows, MaxPerRow: perRow);
    }

    /// <summary>[За 1 год] [За 2 год] [За 24 год] / [🔕 Не нагадувати] / [📞 Зателефонувати] (лише з телефоном і call_enabled: його вже немає в <paramref name="menu"/>).</summary>
    public KeyboardPlan ReminderChoice(string? lang, Guid appointmentId, IReadOnlyList<ReminderChoiceOption> menu, DateTimeOffset expiresAt, CallOffer? offer = null)
    {
        string Label(ReminderChoiceOption o) => o.Number switch
        {
            1 => ChatStrings.Get(lang, "btn.reminder_1h"), 2 => ChatStrings.Get(lang, "btn.reminder_2h"), 3 => ChatStrings.Get(lang, "btn.reminder_24h"),
            4 => ChatStrings.Get(lang, "btn.reminder_none"), _ => ChatStrings.Get(lang, "btn.reminder_call"),
        };
        var options = menu.Select(o => new KeyboardOption(ButtonVerbs.ReminderChoice, Label(o), Method: o.Choice.Method, Offsets: o.Choice.Offsets.ToList())).ToList();
        var rows = new List<IReadOnlyList<PlannedButton>>();
        var first = menu.Select((o, i) => (o, i)).Where(x => x.o.Number <= 3).Select(x => new PlannedButton(Label(x.o), ButtonVerbs.ReminderChoice, x.i)).ToList();
        if (first.Count > 0) rows.Add(first);
        foreach (var (o, i) in menu.Select((o, i) => (o, i)).Where(x => x.o.Number > 3))
            rows.Add([new PlannedButton(Label(o), ButtonVerbs.ReminderChoice, i)]);
        // §25.5.1: пауза після відмови - пункту «Зателефонувати» немає, є явний обхід (безстанова i:phone, не споживає rc).
        if (offer == CallOffer.Cooldown) rows.Add([new PlannedButton(StatelessLabels.Phone(lang), ButtonVerbs.Phone)]);
        return new KeyboardPlan(KeyboardKinds.ReminderChoice, options, rows, AppointmentId: appointmentId, ExpiresAt: expiresAt);
    }

    /// <summary>Рядок на запис: [❌ Скасувати пт 31.10 14:30] [🕐 Змінити час]; останній рядок [📅 Записатися].</summary>
    public KeyboardPlan AppointmentList(string? lang, IReadOnlyList<ChatAppointmentInfo> appointments)
    {
        var options = new List<KeyboardOption>();
        var rows = new List<IReadOnlyList<PlannedButton>>();
        foreach (var a in appointments.Take(MaxListAppointments))
        {
            var cancel = ChatStrings.Format(lang, "btn.cancel_at", ChatTemplates.ShortWhen(lang, a.StartsAt, a.Timezone));
            var cancelAt = options.Count;
            options.Add(new KeyboardOption(ButtonVerbs.CancelAsk, cancel, AppointmentId: a.Id));
            var resched = ChatStrings.Get(lang, "btn.reschedule");
            var reschedAt = options.Count;
            options.Add(new KeyboardOption(ButtonVerbs.Reschedule, resched, AppointmentId: a.Id));
            // Одна кнопка на рядок: у півширини підпис «Скасувати пт 31.10 14:30» обрізається на вузьких екранах.
            rows.Add([new PlannedButton(cancel, ButtonVerbs.CancelAsk, cancelAt)]);
            rows.Add([new PlannedButton(resched, ButtonVerbs.Reschedule, reschedAt)]);
        }
        rows.Add([new PlannedButton(StatelessLabels.Book(lang), ButtonVerbs.Book)]);
        return new KeyboardPlan(KeyboardKinds.AppointmentList, options, rows);
    }

    /// <summary>[Так, скасувати] [Ні, залишити].</summary>
    public KeyboardPlan CancelConfirm(string? lang, Guid appointmentId)
    {
        string yes = ChatStrings.Get(lang, "btn.cancel_yes"), no = ChatStrings.Get(lang, "btn.cancel_no");
        return new(
            KeyboardKinds.CancelConfirm,
            [new(ButtonVerbs.CancelYes, yes, AppointmentId: appointmentId), new(ButtonVerbs.CancelNo, no, AppointmentId: appointmentId)],
            [[new(yes, ButtonVerbs.CancelYes), new(no, ButtonVerbs.CancelNo)]],
            AppointmentId: appointmentId);
    }

    /// <summary>Під T-confirmed, коли вибір нагадування не потрібен: [❌ Скасувати візит].</summary>
    public KeyboardPlan AppointmentActions(string? lang, Guid appointmentId)
    {
        var label = ChatStrings.Get(lang, "btn.cancel_visit");
        return new(KeyboardKinds.AppointmentActions, [new(ButtonVerbs.CancelAsk, label, AppointmentId: appointmentId)], [[new(label, ButtonVerbs.CancelAsk)]],
            AppointmentId: appointmentId);
    }

    /// <summary>/start: [📅 Записатися] [🗓 Мої записи] / [👤 Адміністратор].</summary>
    public KeyboardPlan MainMenu(string? lang) => Stateless(
    [
        [new PlannedButton(StatelessLabels.Book(lang), ButtonVerbs.Book), new PlannedButton(StatelessLabels.My(lang), ButtonVerbs.My)],
        [new PlannedButton(StatelessLabels.Human(lang), ButtonVerbs.Human)],
    ]);

    /// <summary>[📅 Записатися] (порожній список записів).</summary>
    public KeyboardPlan BookOnly(string? lang) => Stateless([[new PlannedButton(StatelessLabels.Book(lang), ButtonVerbs.Book)]]);

    /// <summary>
    /// TASK-782 (§26.9.1): три кнопки <c>mc</c> (повна / вибіркова / не надсилати), по одній у рядку; options несуть рівень і версію тексту
    /// (<paramref name="textVersion"/> = <c>Marketing:ConsentTextVersion</c>). TTL ставить <see cref="ChatKeyboardService"/>.
    /// </summary>
    public KeyboardPlan MarketingConsent(string? lang, string textVersion)
    {
        var options = MarketingKeyboards.ConsentOptions(lang, textVersion);
        return new KeyboardPlan(KeyboardKinds.MarketingConsent, options,
            options.Select((o, i) => (IReadOnlyList<PlannedButton>)[new PlannedButton(o.Label, ButtonVerbs.MarketingConsent, i)]).ToList(), MaxPerRow: 1);
    }

    /// <summary>
    /// Клавіатура кроку потоку запису (TASK-838, §28.5): опції (id/дата/час - з БД) + навігація, розкладка за §28.12.
    /// Списки (послуга/спеціаліст/заклад) - по одній кнопці в рядку; слоти й дати - по 3; навігація - окремі рядки. ≤ 10 кнопок, ≤ 6 рядків.
    /// </summary>
    public KeyboardPlan FlowStep(string? lang, FlowView v, Guid flowId, int version, DateTimeOffset expiresAt, DateTimeOffset now)
    {
        var kind = KeyboardKinds.ForStep(v.Step)!;
        var options = new List<KeyboardOption>();
        var items = new List<PlannedButton>();
        foreach (var i in v.Items)
        {
            string label;
            switch (i.Verb)
            {
                case FlowVerbs.Time:
                    label = FlowTemplates.SlotLabel(lang, i.StartsAt!.Value, v.Names.Timezone, now);
                    break;
                case FlowVerbs.Day:
                    label = FlowTemplates.DayLabel(lang, DateOnly.ParseExact(i.Date!, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
                    break;
                default:
                    label = v.Step == FlowSteps.LastLocation
                        ? ChatKeyboardLayout.SanitizeLabel(ChatStrings.Format(lang, "btn.last_location_yes", ChatKeyboardLayout.SanitizeLabel(i.Label, 22)))
                        : ChatKeyboardLayout.SanitizeLabel(i.Label);
                    break;
            }
            items.Add(new PlannedButton(label, i.Verb, options.Count));
            options.Add(new KeyboardOption(i.Verb, label, LocationId: i.LocationId, ServiceId: i.ServiceId, SpecialistId: i.SpecialistId,
                StartsAt: i.StartsAt, Date: i.Date));
        }
        var navButtons = new List<PlannedButton>();
        foreach (var nav in v.Nav)
        {
            var label = FlowTemplates.NavLabel(lang, nav, nav == FlowNav.More && v.MoreIsRestart);
            navButtons.Add(new PlannedButton(label, ButtonVerbs.FlowNav, options.Count));
            options.Add(new KeyboardOption(ButtonVerbs.FlowNav, label, Nav: nav));
        }
        var rows = new List<IReadOnlyList<PlannedButton>>();
        var grid = v.Step is FlowSteps.Time or FlowSteps.Day;
        if (grid) rows.AddRange(items.Chunk(3).Select(c => (IReadOnlyList<PlannedButton>)c.ToList()));
        else rows.AddRange(items.Select(b => (IReadOnlyList<PlannedButton>)[b]));
        // навігація: до 3 у рядку; на last_location - [Інший заклад][Назад] в одному рядку
        rows.AddRange(navButtons.Chunk(grid || v.Step == FlowSteps.LastLocation ? 2 : 3).Select(c => (IReadOnlyList<PlannedButton>)c.ToList()));
        return new KeyboardPlan(kind, options, rows, ExpiresAt: expiresAt) { FlowId = flowId, FlowVersion = version };
    }

    /// <summary>
    /// Крок закладу, пересортований за відстанню до клієнта (§28.9, TASK-837). ЗБЕРЕЖЕНА версія (options, rows) - усі заклади в порядку назви,
    /// перша сторінка за назвою, без відстаней; INLINE-версія (<see cref="KeyboardPlan.InlineRows"/>) - ≤ PageSize найближчих із відстанню в підписі.
    /// Координати клієнта сюди приходять лише як аргументи й далі не зберігаються.
    /// </summary>
    public KeyboardPlan FlowLocationNear(string? lang, FlowView v, Guid flowId, int version, DateTimeOffset expiresAt, double clientLat, double clientLon)
    {
        var all = v.AllLocations!;
        var pageSize = Math.Max(1, v.Items.Count);
        var options = new List<KeyboardOption>();
        var index = new Dictionary<Guid, int>();
        foreach (var l in all)
        {
            index[l.Id] = options.Count;
            options.Add(new KeyboardOption(FlowVerbs.Location, ChatKeyboardLayout.SanitizeLabel(l.Name), LocationId: l.Id));
        }
        // options ≤ 10 (index однією цифрою): місце під навігацію; «Скасувати» віддаємо першим, коли закладів 8
        var nav = v.Nav.ToList();
        while (all.Count + nav.Count > ChatKeyboardLayout.MaxButtons && nav.Remove(FlowNav.Cancel)) { }
        var navButtons = new List<PlannedButton>();
        foreach (var n in nav)
        {
            var label = n == FlowNav.More ? FlowTemplates.AllLocationsLabel(lang) : FlowTemplates.NavLabel(lang, n, false);
            navButtons.Add(new PlannedButton(label, ButtonVerbs.FlowNav, options.Count));
            options.Add(new KeyboardOption(ButtonVerbs.FlowNav, label, Nav: n));
        }
        var storedRows = new List<IReadOnlyList<PlannedButton>>();
        for (var i = 0; i < Math.Min(pageSize, all.Count); i++)
            storedRows.Add([new PlannedButton(options[i].Label, FlowVerbs.Location, i)]);
        var navRows = navButtons.Chunk(3).Select(c => (IReadOnlyList<PlannedButton>)c.ToList()).ToList();
        storedRows.AddRange(navRows);

        var inline = new List<IReadOnlyList<PlannedButton>>();
        foreach (var (loc, km) in GeoDistance.Sort(all, clientLat, clientLon).Take(pageSize))
            inline.Add([new PlannedButton(FlowTemplates.NearLabel(lang, loc.Name, km), FlowVerbs.Location, index[loc.Id])]);
        inline.AddRange(navRows);
        return new KeyboardPlan(KeyboardKinds.FlowLocation, options, storedRows, ExpiresAt: expiresAt)
        { FlowId = flowId, FlowVersion = version, InlineRows = inline };
    }

    /// <summary>[👤 Передати адміністратору] (T-help, помилка підготовки запису).</summary>
    public KeyboardPlan HumanOnly(string? lang) => Stateless([[new PlannedButton(StatelessLabels.HumanLong(lang), ButtonVerbs.Human)]]);

    /// <summary>/language: [🇬🇧 English] [🇺🇦 Українська] [🇵🇱 Polski] (безстанові; підписи однакові в обох мовах).</summary>
    public KeyboardPlan LanguageChoice() => Stateless(
    [
        [new PlannedButton(ChatStrings.Get(ChatLanguages.En, "language.btn_en"), ButtonVerbs.LangEn),
         new PlannedButton(ChatStrings.Get(ChatLanguages.Uk, "language.btn_uk"), ButtonVerbs.LangUk)],
        [new PlannedButton(ChatStrings.Get(ChatLanguages.Pl, "language.btn_pl"), ButtonVerbs.LangPl)],
    ]);

    private static KeyboardPlan Stateless(IReadOnlyList<IReadOnlyList<PlannedButton>> rows) => new(null, [], rows);

    private static DateOnly ToLocalDate(DateTimeOffset at, string? timezone)
    {
        try
        {
            return DateOnly.FromDateTime(string.IsNullOrWhiteSpace(timezone)
                ? at.UtcDateTime : TimeZoneInfo.ConvertTime(at, TimeZoneInfo.FindSystemTimeZoneById(timezone)).DateTime);
        }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return DateOnly.FromDateTime(at.UtcDateTime);
        }
    }
}
