using System.Globalization;
using System.Text;
using System.Text.Json;
using BeautyCrm.Application.Features.BeautyChatBooking;
using BeautyCrm.Application.Features.BeautyChatFlow;
using BeautyCrm.Infrastructure.Data.Entities;
using BeautyCrm.Infrastructure.Integrations.Channels.Buttons;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace BeautyCrm.Infrastructure.AI.Beauty.Conversations;

// TASK-838 (ADR-020, §28): детермінований запис кнопками. Кроки без LLM: цей файл і ChatBookingFlowService не залежать від шару ШІ
// (гарантує архітектурний тест). Усі переходи - подвійний CAS (клавіатура + потік за version) в одній транзакції ходу (CommitSpec.PreWork).
public sealed partial class ConversationTurnProcessor
{
    /// <summary>Програно CAS клавіатури або потоку: транзакція відкочується, переможець уже відповів.</summary>
    private sealed class FlowCasLostException : Exception;

    private ChatFlowOptions? FlowOpts => services.GetService<ChatFlowOptions>();
    private ChatBookingFlowService Flows => services.GetRequiredService<ChatBookingFlowService>();

    /// <summary>§28.1: ChatFlow:Enabled І кнопки доступні (ChatButtons:Enabled, прапор кнопок каналу, адаптер з actions) І канал не вимкнув запис кнопками.</summary>
    private bool FlowAvailable(Conversation conv) =>
        FlowOpts is { Enabled: true } && ButtonsAvailable(conv) && ChatKeyboardService.ChannelFlowAllowed(conv.Channel?.Settings);

    /// <summary>§28.1 для ходу: додатково режим ≠ suggest (потік у suggest не діє, Q1).</summary>
    private bool FlowAvailable(Turn t) => t.AutoReplies && FlowAvailable(t.Conv);

    private static FlowContext FlowCtx(Conversation c) => new(c.Id, c.ClientId, c.Channel?.LocationId);

    /// <summary>Журнал переходу (§28.14): "button" для ходу, що прийшов текстовим збігом з підписом кнопки (4f), логується як via=text.</summary>
    private void FlowLog(Turn t, FlowState? s, string via, string result) =>
        log.LogInformation("chat_flow conversation={Conversation} flow={Flow} step={Step} version={Version} via={Via} result={Result}",
            t.Conv.Id, s?.Id.ToString() ?? "-", s?.Step ?? "-", s?.Version ?? -1, via == "button" && t.ViaText ? "text" : via, result);

    private Reply FlowReply(string lang, FlowResult r, DateTimeOffset now, string suffix = "", string? prefix = null) =>
        new((prefix ?? "") + FlowTemplates.StepText(lang, r.View!), MessageSenderType.System,
            Keyboard: KeyboardBuilder.FlowStep(lang, r.View!, r.Next!.Id, r.Next.Version, r.Next.ExpiresAt, now), KeySuffix: suffix);

    /// <summary>Спека ходу потоку: у транзакції СПОЧАТКУ CAS клавіатури (якщо це натискання), далі CAS/створення потоку, далі відповіді з новою клавіатурою.</summary>
    private CommitSpec FlowSpec(Turn t, CallbackResolution? res, FlowState? before, FlowResult? r, IReadOnlyList<Reply> replies, bool consume = true, bool geoOffer = true)
    {
        // TASK-837 (§28.9): крок закладу з координатами -> окреме повідомлення T-flow-geo-offer із reply-клавіатурою (Telegram не дозволяє inline+reply разом)
        var offer = geoOffer && GeoOfferApplicable(t, r);
        if (offer) replies = [.. replies, GeoOfferReply(t.Lang)];
        var spec = res is null ? new CommitSpec(replies) : CbSpec(t, res, replies.ToArray());
        return spec with
        {
            OpenReplyKeyboard = offer,
            PreWork = async c =>
            {
                if (consume && res is { Keyboard: { } kb, Replay: false } && !await Keyboards.TryConsumeAsync(kb.Id, res.OptionPosition, t.Batch[0].Id, c))
                    throw new FlowCasLostException();
                if (before is null && r is { IsNew: true })
                {
                    t.ToClear.AddRange(await Keyboards.RevokeActiveAsync(t.Conv.Id, KeyboardKinds.FlowKinds, c));
                    // L2: новий потік витісняє попередній; пропозиція попереднього (крок confirm) стає superseded, її booking_confirm відкликається
                    if (await Flows.GetActiveAsync(t.Conv.Id, c) is { ProposalId: { } oldProposal })
                    {
                        await Booking.SupersedeAsync(t.Conv.Id, c);
                        t.ToClear.AddRange(await Keyboards.RevokeForProposalAsync(t.Conv.Id, oldProposal, c));
                    }
                }
                if (r is not null && !await Flows.PersistAsync(r, before, c)) throw new FlowCasLostException();
            },
        };
    }

    // ------------------------------------------------------------ старт

    private async Task StartFlowAsync(Turn t, CallbackResolution? res, string origin, CancellationToken ct)
    {
        var r = await Flows.StartAsync(FlowCtx(t.Conv), origin, null, ct);
        var reply = r.Next!.Status != FlowStatuses.Active
            ? new Reply(FlowTemplates.NoServices(t.Lang), MessageSenderType.System, Keyboard: KeyboardBuilder.HumanOnly(t.Lang))
            : FlowReply(t.Lang, r, t.Now);
        FlowLog(t, r.Next, origin, r.Next.Status == FlowStatuses.Active ? "ok" : "no_services");
        await CommitManyAsync(t, FlowSpec(t, res, null, r, [reply], consume: false), ct);
    }

    // ------------------------------------------------------------ натискання f*

    private async Task HandleFlowCallbackAsync(Turn t, CallbackResolution res, CancellationToken ct)
    {
        var conv = t.Conv;
        if (!t.AutoReplies)
        {
            await CommitManyAsync(t, CbSpec(t, res), ct); // suggest: f* -> processed без відповіді
            return;
        }
        var kb = res.Keyboard!;
        var flow = kb.FlowId is { } fid ? await Flows.GetAsync(fid, conv.Id, ct) : null;
        if (flow is null || !flow.IsActive || flow.Version != kb.FlowVersion || res.Option is not { } opt)
        {
            FlowLog(t, flow, "button", "stale_step");
            await CommitManyAsync(t, CbSpec(t, res, await StaleReplyAsync(t, kb.Kind, ct)), ct);
            return;
        }
        if (res.Verb == ButtonVerbs.FlowTime)
        {
            await HandleFlowSlotAsync(t, res, flow, opt, ct);
            return;
        }
        // §28.9: «Усі заклади» з пересортованого кроку - звичайний список із початку з приміткою «Сортування за відстанню скинуто.»
        var geoReset = flow.Step == FlowSteps.Location && opt is { Verb: ButtonVerbs.FlowNav, Nav: FlowNav.More } && FlowTemplates.IsAllLocationsLabel(opt.Label);
        var r = await Flows.ApplyAsync(geoReset ? flow with { ListCursor = null } : flow, FlowCtx(conv),
            new FlowEvent(res.Verb, opt.ServiceId, opt.SpecialistId, opt.LocationId, opt.Date, opt.StartsAt, opt.Nav), ct);
        if (geoReset && r is { IsStep: true, View: { } resetView }) r = r with { View = resetView with { Notice = FlowNotices.GeoReset } };
        FlowLog(t, flow, "button", r.Code);
        await CommitFlowResultAsync(t, res, flow, r, ct, GeoChosenPrefix(t.Lang, conv, res.Verb, r));
    }

    private async Task CommitFlowResultAsync(Turn t, CallbackResolution res, FlowState flow, FlowResult r, CancellationToken ct, Reply? prefix = null)
    {
        switch (r.Code)
        {
            case FlowResultCodes.Invalid:
                await CommitManyAsync(t, CbSpec(t, res, await StaleReplyAsync(t, res.Keyboard?.Kind, ct)), ct);
                return;
            case FlowResultCodes.Cancelled:
                await CommitManyAsync(t, FlowSpec(t, res, flow, r, [new Reply(FlowTemplates.Cancelled(t.Lang), MessageSenderType.System)]), ct);
                return;
            case FlowResultCodes.NoServices:
                await CommitManyAsync(t, FlowSpec(t, res, flow, r, [new Reply(FlowTemplates.NoServices(t.Lang), MessageSenderType.System, Keyboard: KeyboardBuilder.HumanOnly(t.Lang))]), ct);
                return;
            default:
                await CommitManyAsync(t, FlowSpec(t, res, flow, r, prefix is null ? [FlowReply(t.Lang, r, t.Now)] : [prefix, FlowReply(t.Lang, r, t.Now)]), ct);
                return;
        }
    }

    /// <summary>ft: PrepareAsync (з flow_id) -> T-summary + booking_confirm, потік -> confirm. slot_not_offered|invalid_start -> option_unavailable зі свіжим time.</summary>
    private async Task HandleFlowSlotAsync(Turn t, CallbackResolution res, FlowState flow, KeyboardOption opt, CancellationToken ct)
    {
        var conv = t.Conv;
        var ctx = FlowCtx(conv);
        var prep = await services.GetRequiredService<ChatCouponOffers>().PrepareAsync(Booking,
            new ChatPrepareRequest(conv.Id, flow.LocationId!.Value, flow.ServiceId!.Value, flow.SpecialistId!.Value, opt.StartsAt!.Value, FlowId: flow.Id), ct);
        if (prep.IsOk)
        {
            var p = prep.Value!;
            var s = p.Summary;
            var dto = new ChatBookingSummaryDto(s.ServiceName, s.SpecialistName, s.LocationName, s.Address, s.LocalDate, s.LocalTime, s.Timezone,
                s.DurationMinutes, s.PriceOriginal, s.PriceFinal, s.PromotionName, s.CouponOutcome);
            var ttl = Math.Max(1, (int)Math.Round((p.ExpiresAt - t.Now).TotalMinutes));
            var summary = new Reply(ChatSummaryText.Format(t.Lang, dto, ttl, promptOpts.CurrencyLabel, buttons: true), MessageSenderType.System,
                ShowProposalId: p.ProposalId, Keyboard: KeyboardBuilder.BookingConfirm(t.Lang, p.ProposalId), KeySuffix: ":s");
            var confirm = Flows.ToConfirm(flow, p.ProposalId);
            FlowLog(t, flow, "button", "ok");
            var journal1 = new AiActionRecord(Guid.NewGuid(), conv.TenantId, ClientChatToolNames.PrepareBooking, $"proposal:{p.ProposalId}", t.Now,
                AiActionStatus.Done, false, t.Mode, JsonSerializer.Serialize(new { via = "flow", flowId = flow.Id }), conv.Id);
            await CommitManyAsync(t, FlowSpec(t, res, flow, confirm, [summary]) with { Journal = [journal1] }, ct);
            return;
        }
        if (prep.Error!.Code is "slot_not_offered" or "invalid_start")
        {
            var r = await Flows.SlotUnavailableAsync(flow, ctx, opt.StartsAt!.Value, ct);
            FlowLog(t, flow, "button", FlowResultCodes.OptionUnavailable);
            await CommitFlowResultAsync(t, res, flow, r, ct);
            return;
        }
        var again = await Flows.ReshowAsync(flow, ctx, null, ct);
        FlowLog(t, flow, "button", "prepare_failed");
        await CommitManyAsync(t, FlowSpec(t, res, flow, again,
            [new Reply(ChatTemplates.Fallback(t.Lang), MessageSenderType.System, Keyboard: KeyboardBuilder.HumanOnly(t.Lang)), FlowReply(t.Lang, again, t.Now, ":f")]), ct);
    }

    // ------------------------------------------------------------ пропозиція з потоку (by / bn / bo)

    private sealed record FlowProposal(FlowState Flow, ChatProposal Proposal);

    /// <summary>
    /// §28.8: для пропозиції з flow_id потік має бути active, на confirm і вказувати на цю пропозицію. null - пропозиція не з потоку;
    /// другий елемент false - пропозиція з потоку, але потік недійсний (proposal_not_active -> T-action-stale).
    /// </summary>
    private async Task<(FlowProposal? Fp, bool Ok)> FlowProposalGateAsync(Turn t, Guid proposalId, CancellationToken ct)
    {
        var p = await Booking.GetProposalAsync(t.Conv.Id, proposalId, ct);
        if (p?.FlowId is not { } flowId) return (null, true);
        var flow = await Flows.GetActiveAsync(t.Conv.Id, ct);
        if (flow is null || flow.Id != flowId || flow.Step != FlowSteps.Confirm || flow.ProposalId != proposalId) return (null, false);
        return (new FlowProposal(flow, p), true);
    }

    /// <returns>true - відповідь зафіксовано тут; false - іти звичайним шляхом (потік уже завершено/скасовано).</returns>
    private async Task<bool> ApplyFlowProposalOutcomeAsync(Turn t, CallbackResolution res, ButtonActionResult r, FlowProposal fp, CancellationToken ct)
    {
        var ctx = FlowCtx(t.Conv);
        var (flow, p) = (fp.Flow, fp.Proposal);
        switch (r.Code)
        {
            case ButtonResultCodes.Confirmed or ButtonResultCodes.AlreadyConfirmed:
                await Flows.FinishAsync(flow.Id, FlowStatuses.Completed, null, ct);
                FlowLog(t, flow, "button", "completed");
                return false;
            case ButtonResultCodes.Declined:
                await Flows.FinishAsync(flow.Id, FlowStatuses.Cancelled, FlowCancelReasons.Declined, ct);
                FlowLog(t, flow, "button", "declined");
                return false;
            case ButtonResultCodes.OtherTime:
            {
                var back = await Flows.ReturnToTimeAsync(flow, ctx, p.StartsAt, resetDay: false, FlowNotices.OtherTime, ct);
                FlowLog(t, flow, "button", "other_time");
                await CommitManyAsync(t, FlowSpec(t, res, flow, back, [FlowReply(t.Lang, back, t.Now)], consume: false), ct);
                return true;
            }
            case ButtonResultCodes.SlotTaken or ButtonResultCodes.Expired:
            {
                var back = await Flows.ReturnToTimeAsync(flow, ctx, null, resetDay: true, null, ct);
                var text = r.Code == ButtonResultCodes.SlotTaken ? ChatTemplates.SlotTaken(t.Lang) : ChatTemplates.Expired(t.Lang);
                FlowLog(t, flow, "button", r.Code);
                await CommitManyAsync(t, FlowSpec(t, res, flow, back, [new Reply(text, MessageSenderType.System), FlowReply(t.Lang, back, t.Now, ":f")], consume: false), ct);
                return true;
            }
            case ButtonResultCodes.PriceChanged:
            {
                var prep = await services.GetRequiredService<ChatCouponOffers>().PrepareAsync(Booking,
                    new ChatPrepareRequest(t.Conv.Id, p.LocationId, p.ServiceId, p.SpecialistId, p.StartsAt, FlowId: flow.Id), ct);
                if (prep.IsOk)
                {
                    var np = prep.Value!;
                    var s = np.Summary;
                    var dto = new ChatBookingSummaryDto(s.ServiceName, s.SpecialistName, s.LocationName, s.Address, s.LocalDate, s.LocalTime, s.Timezone,
                        s.DurationMinutes, s.PriceOriginal, s.PriceFinal, s.PromotionName, s.CouponOutcome);
                    var ttl = Math.Max(1, (int)Math.Round((np.ExpiresAt - t.Now).TotalMinutes));
                    var again = Flows.ToConfirm(flow, np.ProposalId);
                    FlowLog(t, flow, "button", "price_changed");
                    await CommitManyAsync(t, FlowSpec(t, res, flow, again,
                    [
                        new Reply(ChatTemplates.PriceChanged(t.Lang), MessageSenderType.System),
                        new Reply(ChatSummaryText.Format(t.Lang, dto, ttl, promptOpts.CurrencyLabel, buttons: true), MessageSenderType.System,
                            ShowProposalId: np.ProposalId, Keyboard: KeyboardBuilder.BookingConfirm(t.Lang, np.ProposalId), KeySuffix: ":s"),
                    ], consume: false), ct);
                    return true;
                }
                var back = await Flows.ReturnToTimeAsync(flow, ctx, null, resetDay: true, null, ct);
                await CommitManyAsync(t, FlowSpec(t, res, flow, back, [new Reply(ChatTemplates.PriceChanged(t.Lang), MessageSenderType.System), FlowReply(t.Lang, back, t.Now, ":f")], consume: false), ct);
                return true;
            }
            default:
                return false; // limit/failed -> handoff скасує потік; proposal_not_active -> звичайний T-action-stale
        }
    }

    /// <summary>Текстове «Так»/«Ні»/інше на пропозиції з потоку: завершення потоку (completed / declined / повернення на time без повідомлення).</summary>
    private async Task FlowProposalTextEndedAsync(Turn t, Guid proposalId, string outcome, CancellationToken ct)
    {
        if (FlowOpts is not { Enabled: true }) return;
        var flow = await Flows.GetActiveAsync(t.Conv.Id, ct);
        if (flow is null || flow.ProposalId != proposalId) return;
        switch (outcome)
        {
            case "completed": await Flows.FinishAsync(flow.Id, FlowStatuses.Completed, null, ct); break;
            case "declined": await Flows.FinishAsync(flow.Id, FlowStatuses.Cancelled, FlowCancelReasons.Declined, ct); break;
            default: // superseded: потік повертається на time (його повторить ШІ-конвеєр TASK-840 або наступне натискання «Записатися»)
                var back = await Flows.ReturnToTimeAsync(flow, FlowCtx(t.Conv), null, resetDay: false, null, ct);
                await Flows.PersistAsync(back, flow, ct);
                break;
        }
        FlowLog(t, flow, "text", outcome);
    }

    // ------------------------------------------------------------ термін, handoff, sweeper

    /// <summary>T-flow-expired + [📅 Почати знову], не частіше разу на 10 хв (§28.6).</summary>
    private async Task HandleFlowExpiredAsync(Turn t, CallbackResolution res, CancellationToken ct)
    {
        FlowLog(t, null, "button", "flow_expired");
        Reply? reply = t.AutoReplies && !await RecentTemplateAsync(t.Conv.Id, FlowTemplates.Expired(t.Lang), StaleThrottle, t.Now, ct)
            ? new Reply(FlowTemplates.Expired(t.Lang), MessageSenderType.System,
                Keyboard: new KeyboardPlan(null, [], [[new PlannedButton(FlowTemplates.StartAgain(t.Lang), ButtonVerbs.Book)]]))
            : null;
        await CommitManyAsync(t, CbSpec(t, res, reply), ct);
    }

    /// <summary>Вхід у handoff: активний потік -> cancelled (handoff), його клавіатури відкликаються (у транзакції ходу).</summary>
    private async Task CancelFlowOnHandoffAsync(Turn t, List<Guid> clear, CancellationToken ct)
    {
        if (FlowOpts is null) return;
        var flow = await Flows.GetActiveAsync(t.Conv.Id, ct);
        if (flow is not null) await Flows.FinishAsync(flow.Id, FlowStatuses.Cancelled, FlowCancelReasons.Handoff, ct);
        clear.AddRange(await Keyboards.RevokeActiveAsync(t.Conv.Id, KeyboardKinds.FlowKinds, ct));
    }

    // ------------------------------------------------------------ активний потік і його клавіатура (4f, СТАН ЗАПИСУ)

    /// <summary>Активний потік розмови; протермінований (термін минув, sweeper ще не встиг) завершується тут і не вважається активним.</summary>
    private async Task<FlowState?> ActiveFlowAsync(Turn t, CancellationToken ct)
    {
        var flow = await Flows.GetActiveAsync(t.Conv.Id, ct);
        if (flow is null) return null;
        if (t.Now < flow.ExpiresAt) return flow;
        await Flows.FinishAsync(flow.Id, FlowStatuses.Expired, null, ct);
        return null;
    }

    private sealed record FlowKeyboard(Guid Id, string Kind, string Status, Guid MessageId, DateTimeOffset ExpiresAt, Guid FlowId, int FlowVersion,
        IReadOnlyList<KeyboardOption> Options);

    /// <summary>Чинна клавіатура кроку: активна, тієї ж версії, що й потік, не протермінована. null - її немає (відкликана, використана).</summary>
    private async Task<FlowKeyboard?> ActiveFlowKeyboardAsync(FlowState flow, DateTimeOffset now, CancellationToken ct)
    {
        var k = await db.ChatKeyboards.AsNoTracking().Where(x => x.FlowId == flow.Id && x.FlowVersion == flow.Version
                && x.Status == KeyboardStatuses.Active && x.ExpiresAt > now).FirstOrDefaultAsync(ct);
        if (k is null || KeyboardKinds.StepOf(k.Kind) != flow.Step || KeyboardJson.TryParse(k.Options) is not { Count: > 0 } options) return null;
        return new FlowKeyboard(k.Id, k.Kind, k.Status, k.MessageId, k.ExpiresAt, flow.Id, flow.Version, options);
    }

    // ------------------------------------------------------------ крок 4f: текстовий вибір кроку (§28.7)

    /// <summary>
    /// NFKC, нижній регістр, без емодзі й маркерів кнопок (<c>➡⬅✖↩✅📅📍</c>, усі символи So/Cf, селектори варіантів), стиснуті пробіли.
    /// </summary>
    public static string NormalizeChoice(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var sb = new StringBuilder();
        foreach (var rune in text.Normalize(NormalizationForm.FormKC).ToLowerInvariant().EnumerateRunes())
        {
            if (rune.Value is 0xFE0E or 0xFE0F) continue;
            if (Rune.GetUnicodeCategory(rune) is UnicodeCategory.OtherSymbol or UnicodeCategory.Format or UnicodeCategory.Control && !Rune.IsWhiteSpace(rune)) continue;
            sb.Append(rune.ToString());
        }
        return string.Join(' ', sb.ToString().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    }

    /// <summary>
    /// Крок 4f (§28.7): текст, що збігається РІВНО з одним підписом чинної клавіатури кроку (на <c>last_location</c> ще «так» і «інший»/«інший заклад»/«ні»),
    /// обробляється як натискання цієї опції: ті самі перевірки опції під RLS, CAS клавіатури й потоку, 0 викликів LLM. Збігу немає або їх кілька -
    /// false: хід іде далі (крок 5…8). Нумерованих відповідей немає. Лише для одного повідомлення в пакеті, поза confirm.
    /// </summary>
    /// <returns>true - хід завершено тут.</returns>
    private async Task<bool> TryFlowTextChoiceAsync(Turn t, List<Message> texts, CancellationToken ct)
    {
        if (!FlowAvailable(t) || t.Batch.Count != 1 || texts.Count != 1 || t.Conv.AiState == "handoff") return false;
        var typed = NormalizeChoice(texts[0].Body);
        if (typed.Length == 0 || typed.Length > 64) return false;
        var flow = await ActiveFlowAsync(t, ct);
        if (flow is null || flow.Step == FlowSteps.Confirm) return false;
        var kb = await ActiveFlowKeyboardAsync(flow, t.Now, ct);
        if (kb is null) return false;

        var matches = kb.Options.Select((o, i) => (o, i)).Where(x => NormalizeChoice(x.o.Label) == typed).Select(x => x.i).ToList();
        if (flow.Step == FlowSteps.LastLocation && matches.Count <= 1)
        {
            var mapped = typed switch
            {
                "так" or "yes" => kb.Options.ToList().FindIndex(o => o.Verb == ButtonVerbs.FlowLocation),
                "інший" or "інший заклад" or "ні" or "other" or "another" or "another venue" or "no" => kb.Options.ToList().FindIndex(o => o.Verb == ButtonVerbs.FlowNav && o.Nav == FlowNav.OtherLocation),
                _ => -1,
            };
            if (mapped >= 0) matches = [mapped];
        }
        if (matches.Count != 1) return false;

        // §28.6: текстовий вибір рахується в ліміті натискань; понад ліміт - T-rate-limited раз на хвилину, решта тиша
        if (!CallbackLimiter.TryAcquire(t.Conv.Id))
        {
            Reply? limited = !await RecentTemplateAsync(t.Conv.Id, ChatTemplates.RateLimited(t.Lang), TimeSpan.FromMinutes(1), t.Now, ct)
                ? new Reply(ChatTemplates.RateLimited(t.Lang), MessageSenderType.System) : null;
            await CommitManyAsync(t, new CommitSpec(limited is null ? [] : [limited]) { InboundStatus = Skipped }, ct);
            return true;
        }

        var pos = matches[0];
        var option = kb.Options[pos];
        t.ViaText = true;
        var info = new KeyboardInfo(kb.Id, kb.Kind, kb.Status, kb.MessageId, null, null, kb.ExpiresAt, null, null, null, kb.FlowId, kb.FlowVersion);
        await HandleFlowCallbackAsync(t, new CallbackResolution(CallbackOutcome.Valid, option.Verb, pos, info, option, pos, false, t.Now), ct);
        return true;
    }
}
