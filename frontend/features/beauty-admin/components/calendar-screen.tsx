"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { BeautyApiError, humanizeError } from "@/features/beauty-auth/errors";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useT } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { Translator } from "@/lib/i18n";
import { useAbsences, useCalendarWeek, useCancelAppointment, useLocations, useMoveAppointment, useSetAppointmentStatus } from "../hooks/use-beauty-admin";
import { accessOf } from "@/features/beauty-auth/access";
import { canEditLocations, seesOnlyOwnCalendar } from "@/features/beauty-auth/permissions";
import { MAX_CANCEL_REASON, cancelledByLabel, cancelledByShort, isClientTelegramCancel } from "../cancellation";
import { ConfirmedBadge } from "./client-confirmed-badge";
import { CouponBadge } from "./coupon-badge";
import { addDaysIso, clock, dayIndex, minutesOfDay } from "../format";
import { useDuration } from "../use-i18n-helpers";
import { bookableAt } from "../../beauty-shared/availability";
import { instantToLocal } from "../../beauty-shared/zone-time";
import type { Absence, Appointment, CalendarKind, DayAvailability, MinuteInterval, PatchableStatus } from "../types";
import { ReminderPoints } from "./reminder-points";
import { CheckRow } from "./staff-parts";
import { Badge, Card, Chip, FIELD_INPUT, FIELD_LABEL, PageHeader, PrimaryButton, QueryState, SecondaryButton, STATUS_TONE, TextLink } from "./ui";

/** Діапазон сітки за замовчуванням (години доби [start, end)); реальний приходить із `gridStartHour/gridEndHour` (F1). */
const DEFAULT_START_HOUR = 9;
const DEFAULT_END_HOUR = 21;
/** Висота години в px. Висота блоку = тривалість послуги × PX_PER_HOUR. */
const PX_PER_HOUR = 56;
const MIN_BLOCK_PX = 28;
/** Вихідний закладу: діагональний штрих + тло. */
const CLOSED_STRIPES = "repeating-linear-gradient(135deg, transparent 0 8px, rgba(63,58,85,0.14) 8px 10px)";
/** Відсутність майстра: діагональний штрих. */
const ABSENCE_STRIPES = "repeating-linear-gradient(135deg, transparent 0 8px, rgba(74,69,96,0.12) 8px 10px)";
/** Майстер не працює (поза графіком): крапковий візерунок на світлому тлі. */
const OFF_DOTS = "radial-gradient(rgba(74,69,96,0.32) 1px, transparent 1.2px)";
/** Поза годинами закладу: горизонтальні лінії на темнішому тлі. */
const HOURS_LINES = "repeating-linear-gradient(0deg, transparent 0 5px, rgba(63,58,85,0.2) 5px 6px)";

const KIND_VIEW: Record<CalendarKind, { swatch: string; block: string }> = {
  visit: { swatch: "bg-[#EADCF2]", block: "bg-[#EADCF2] text-[#3B1A4D]" },
  promo: { swatch: "bg-[#FDE9DC]", block: "bg-[#FDE9DC] text-[#7A2308]" },
  new: { swatch: "bg-[#DDF3E6]", block: "bg-[#DDF3E6] text-[#145A32]" },
  online: { swatch: "bg-[#E3E9FB]", block: "bg-[#E3E9FB] text-[#223A8C]" },
  break: { swatch: "bg-[#E9E6EF]", block: "bg-[#E9E6EF] text-[#4A4560]" },
};

function blockGeometry(a: Appointment, startHour: number) {
  const top = ((minutesOfDay(a.startsAt) - startHour * 60) / 60) * PX_PER_HOUR + 1;
  const height = Math.max((a.durationMinutes / 60) * PX_PER_HOUR - 2, MIN_BLOCK_PX);
  return { top, height };
}

function timeRange(a: Appointment) {
  const s = minutesOfDay(a.startsAt);
  return `${clock(s)}–${clock(s + a.durationMinutes)}`;
}

const rangeLabel = (i: MinuteInterval) => `${clock(i.from)}–${clock(i.to)}`;

/**
 * Затінення недоступного часу в колонці дня (F1): «Заклад не працює» / «Не працює» на весь день або сегменти
 * «Заклад зачинено» (поза годинами закладу) і «Не працює» (поза графіком майстра). Кліків не перехоплює.
 */
function AvailabilityShade({ day, startHour, endHour }: { day: DayAvailability; startHour: number; endHour: number }) {
  const t = useT("calendar");
  if (day.state === "location_hours_off") {
    return (
      <div
        data-testid="hours-day-off"
        className="pointer-events-none absolute inset-0 overflow-hidden bg-[#D9D3E6] px-1.5 py-1 text-[11px] leading-tight font-semibold text-[#3F3A55]"
        style={{ backgroundImage: HOURS_LINES }}
      >
        <span className="block">{t("shade.locationOff")}</span>
        <span className="block font-normal">{t("shade.locationOffNote")}</span>
      </div>
    );
  }
  if (day.state === "master_off") {
    return (
      <div
        data-testid="master-off"
        className="pointer-events-none absolute inset-0 overflow-hidden bg-[#F3F0F8] px-1.5 py-1 text-[11px] leading-tight font-semibold text-[#4A4560]"
        style={{ backgroundImage: OFF_DOTS, backgroundSize: "7px 7px" }}
      >
        <span className="block">{t("shade.masterOff")}</span>
        <span className="block font-normal">{t("shade.masterOffNote")}</span>
      </div>
    );
  }
  if (day.state !== "open") return null;
  const lo = startHour * 60;
  const hi = endHour * 60;
  const seg = (list: MinuteInterval[]) =>
    list
      .map((i) => ({ from: Math.max(i.from, lo), to: Math.min(i.to, hi) }))
      .filter((i) => i.to > i.from)
      .map((i) => ({ ...i, top: ((i.from - lo) / 60) * PX_PER_HOUR, height: ((i.to - i.from) / 60) * PX_PER_HOUR }));
  return (
    <>
      {seg(day.hoursOff).map((i) => (
        <div
          key={`h${i.from}`}
          data-testid="shade-hours"
          className="pointer-events-none absolute right-0 left-0 overflow-hidden bg-[#D9D3E6] px-1.5 py-0.5 text-[11px] leading-tight font-semibold text-[#3F3A55]"
          style={{ top: i.top, height: i.height, backgroundImage: HOURS_LINES }}
        >
          {i.height >= 30 ? t("shade.closed") : null}
        </div>
      ))}
      {seg(day.masterOff).map((i) => (
        <div
          key={`m${i.from}`}
          data-testid="shade-master"
          className="pointer-events-none absolute right-0 left-0 overflow-hidden bg-[#F3F0F8] px-1.5 py-0.5 text-[11px] leading-tight font-semibold text-[#4A4560]"
          style={{ top: i.top, height: i.height, backgroundImage: OFF_DOTS, backgroundSize: "7px 7px" }}
        >
          {i.height >= 30 ? t("shade.masterOff") : null}
        </div>
      ))}
    </>
  );
}

/** Помилка зміни статусу: закритий запис (409 appointment_closed) - дружній текст; решта - за кодом без серверних текстів. */
export function statusErrorText(e: unknown, t: Translator<"calendar"> = ukT("calendar"), common: (e: unknown, fallback: string) => string = humanizeError): string {
  if (e instanceof BeautyApiError && e.code === "appointment_closed") return t("errors.alreadyClosed");
  return common(e, t("errors.status"));
}

function AppointmentPanel({
  appt,
  dayLabel,
  onCancelled,
  onMoved,
  onStatusChanged,
  canChangeStatus,
  moveProblem,
  outOfHours,
}: {
  appt: Appointment;
  dayLabel: string;
  onCancelled: (refund: number) => void;
  onMoved: (newStart: string) => void;
  /** Результат зміни статусу (підтвердження/завершення/«не прийшов») для повідомлення над панеллю. */
  onStatusChanged: (message: string) => void;
  /** owner/admin - будь-який запис, specialist - лише власний (інакше backend віддасть 404). */
  canChangeStatus: boolean;
  /** Чому новий час недоступний (F1: у недоступні клітинки записи не переносяться) або `null`. */
  moveProblem?: (startsAt: string, durationMinutes: number) => string | null;
  /** Поточний запис припадає на недоступний час (залишається видимим із попередженням). */
  outOfHours?: boolean;
}) {
  const t = useT("calendar");
  const fmt = useFormat();
  const errorText = useErrorText();
  const durationLabel = useDuration();
  const [confirming, setConfirming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [newStart, setNewStart] = useState(appt.startsAt);
  const cancel = useCancelAppointment();
  const move = useMoveAppointment();
  const statusMutation = useSetAppointmentStatus();
  const [ask, setAsk] = useState<"completed" | "no_show" | null>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const askTitleId = useId();
  const moveInputId = useId();
  const reasonId = useId();
  const zone = useLocations().data?.find((l) => l.id === appt.locationId)?.timezone;
  const [reason, setReason] = useState("");
  const cancelledByTelegram = isClientTelegramCancel(appt);
  const closed = appt.status === "completed" || appt.status === "cancelled" || appt.status === "no_show";
  const terms = appt.cancellation;
  // Візит у майбутньому (за часом закладу) завершити можна (backend не забороняє), але з попередженням.
  const notStarted = appt.startsAt > instantToLocal(new Date().toISOString(), zone);
  const canAct = canChangeStatus && !closed && appt.kind !== "break";
  const showStatusActions = canAct && !moving && !confirming && ask === null;
  useEffect(() => {
    if (ask) askRef.current?.focus();
  }, [ask]);
  const change = (status: PatchableStatus) => {
    statusMutation.reset();
    statusMutation.mutate(
      { id: appt.id, status },
      {
        onSuccess: () => {
          setAsk(null);
          onStatusChanged(t(`notice.${status}`));
        },
        onError: () => setAsk(null),
      },
    );
  };
  const problem = moving && newStart && newStart !== appt.startsAt ? (moveProblem?.(newStart, appt.durationMinutes) ?? null) : null;

  return (
    <>
      <div className="text-base font-semibold">{appt.clientName}</div>
      <div className="text-sm">{appt.serviceName}</div>
      <div className="text-sm text-(--muted)">
        {dayLabel}, {timeRange(appt)} ({durationLabel(appt.durationMinutes)})
      </div>
      {/* Ціни немає у відповіді без права (§30.5): рядок не показуємо, а не пишемо 0 ₴. */}
      {typeof appt.priceFinal === "number" ? <div className="text-sm font-semibold" data-testid="appt-price">{fmt.money(appt.priceFinal)}</div> : null}
      <Badge tone={STATUS_TONE[appt.status]} className="self-start">
        <span data-testid="appt-status">{t(`status.${appt.status}`)}</span>
      </Badge>
      {appt.status === "cancelled" ? (
        <div className="flex flex-col gap-0.5 rounded-xl bg-(--page) p-3 text-sm" data-testid="cancel-info">
          <span className="font-semibold">{cancelledByTelegram ? t("cancelledBy.clientTelegram") : cancelledByLabel(appt.cancelledBy, t)}</span>
          {appt.cancelledAt ? <span className="text-(--muted)">{fmt.dateTime(appt.cancelledAt)}</span> : null}
          {appt.cancelReason && !cancelledByTelegram ? <span>{t("panel.reason", { reason: appt.cancelReason })}</span> : null}
        </div>
      ) : null}
      {appt.clientConfirmedAt && appt.status !== "cancelled" ? <ConfirmedBadge at={appt.clientConfirmedAt} timezone={zone} /> : null}
      {outOfHours ? (
        <p role="status" data-testid="out-of-hours-note" className="rounded-xl bg-[#FFF1CC] px-3 py-2 text-[13px] text-[#5C3900]">
          {t("panel.outOfHours")}
        </p>
      ) : null}
      {appt.reminders && appt.status !== "cancelled" ? <ReminderPoints reminders={appt.reminders} timezone={zone} /> : null}
      {appt.clientId ? <TextLink href={`/beauty/clients/${appt.clientId}`}>{t("panel.clientProfile")}</TextLink> : null}
      {appt.kind === "promo" ? <Badge tone="promo" className="self-start">{t("panel.promo", { name: appt.promotionName || t("panel.promoFallback") })}</Badge> : null}
      <CouponBadge appt={appt} />
      {appt.kind === "online" ? <Badge tone="now" className="self-start">{t("panel.online")}</Badge> : null}
      {cancel.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {errorText.error(cancel.error, t("errors.cancel"))}
        </p>
      ) : null}
      {statusMutation.isError ? (
        <p role="alert" data-testid="status-error" className="text-sm text-[#8A1F1F]">
          {statusErrorText(statusMutation.error, t, errorText.error)}
        </p>
      ) : null}
      {moving ? (
        <form
          className="flex flex-col gap-2 rounded-xl bg-(--page) p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newStart || newStart === appt.startsAt || problem) return;
            move.mutate({ id: appt.id, startsAt: newStart }, { onSuccess: () => onMoved(newStart) });
          }}
        >
          <label htmlFor={moveInputId} className={FIELD_LABEL}>
            {t("move.label")}
          </label>
          <input
            id={moveInputId}
            type="datetime-local"
            step={900}
            required
            value={newStart}
            onChange={(e) => setNewStart(e.target.value)}
            className={FIELD_INPUT}
          />
          {problem ? (
            <p role="alert" data-testid="move-problem" className="text-sm text-[#8A1F1F]">
              {problem}
            </p>
          ) : null}
          {move.isError ? (
            <p role="alert" className="text-sm text-[#8A1F1F]">
              {errorText.error(move.error, t("errors.move"))}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <PrimaryButton type="submit" disabled={move.isPending || !newStart || newStart === appt.startsAt || !!problem}>
              {move.isPending ? t("move.saving") : t("move.save")}
            </PrimaryButton>
            <SecondaryButton onClick={() => setMoving(false)}>{t("move.keep")}</SecondaryButton>
          </div>
        </form>
      ) : null}
      {ask ? (
        <div
          ref={askRef}
          tabIndex={-1}
          role="group"
          aria-labelledby={askTitleId}
          data-testid="status-confirm"
          className="flex flex-col gap-2 rounded-xl bg-(--page) p-3 outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
        >
          <p id={askTitleId} className="text-sm font-semibold">
            {t(ask === "completed" ? "ask.completedTitle" : "ask.noShowTitle")}
          </p>
          {ask === "completed" ? (
            <>
              <p className="text-sm">
                {t("ask.completedText", { price: typeof appt.priceFinal === "number" ? ` (${fmt.money(appt.priceFinal)})` : "" })}
              </p>
              {notStarted ? (
                <p role="status" data-testid="complete-future-warning" className="rounded-xl bg-[#FFF1CC] px-3 py-2 text-[13px] text-[#5C3900]">
                  {t("ask.future", { date: fmt.dateTime(appt.startsAt) })}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm">{t("ask.noShowText")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <PrimaryButton disabled={statusMutation.isPending} onClick={() => change(ask)}>
              {statusMutation.isPending ? t("saving") : ask === "completed" ? t("ask.yesCompleted") : t("ask.yesNoShow")}
            </PrimaryButton>
            <SecondaryButton disabled={statusMutation.isPending} onClick={() => setAsk(null)}>
              {t("ask.back")}
            </SecondaryButton>
          </div>
        </div>
      ) : null}
      <div className="mt-1.5 flex flex-wrap gap-2">
        {showStatusActions && appt.status === "pending" ? (
          <PrimaryButton disabled={statusMutation.isPending} onClick={() => change("confirmed")}>
            {statusMutation.isPending ? t("panel.confirming") : t("panel.confirm")}
          </PrimaryButton>
        ) : null}
        {showStatusActions ? (
          <>
            <PrimaryButton
              onClick={() => {
                statusMutation.reset();
                setAsk("completed");
              }}
            >
              {t("panel.complete")}
            </PrimaryButton>
            <SecondaryButton
              onClick={() => {
                statusMutation.reset();
                setAsk("no_show");
              }}
            >
              {t("panel.noShow")}
            </SecondaryButton>
          </>
        ) : null}
        {!moving && !confirming && ask === null && !closed ? (
          <SecondaryButton
            onClick={() => {
              setNewStart(appt.startsAt);
              move.reset();
              setMoving(true);
            }}
          >
            {t("panel.move")}
          </SecondaryButton>
        ) : null}
        {confirming ? (
          <>
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor={reasonId} className={FIELD_LABEL}>
                {t("cancelForm.reason")}
              </label>
              <textarea
                id={reasonId}
                rows={2}
                maxLength={MAX_CANCEL_REASON}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={`${reasonId}-count`}
                className={`${FIELD_INPUT} py-2`}
              />
              <span id={`${reasonId}-count`} className="text-[13px] text-(--muted)">
                {reason.length}/{MAX_CANCEL_REASON}
              </span>
            </div>
            <PrimaryButton
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ id: appt.id, reason: reason.trim() || undefined }, { onSuccess: (r) => onCancelled(r.refundAmount) })}
            >
              {cancel.isPending ? t("cancelForm.busy") : t("cancelForm.yes")}
            </PrimaryButton>
            <SecondaryButton onClick={() => setConfirming(false)}>{t("cancelForm.keep")}</SecondaryButton>
          </>
        ) : !moving && ask === null && !closed ? (
          <SecondaryButton onClick={() => setConfirming(true)}>{t("panel.cancel")}</SecondaryButton>
        ) : null}
      </div>
      {confirming ? (
        <p className="text-[13px] text-(--muted)">
          {terms
            ? t("cancelForm.terms", {
                hours: terms.windowHours,
                inside: terms.refundPercentInWindow,
                outside: terms.refundPercentOutside,
                fee: terms.deductFee && terms.feePercent > 0 ? t("cancelForm.fee", { percent: terms.feePercent }) : "",
              })
            : t("cancelForm.fallback")}
        </p>
      ) : null}
    </>
  );
}

function availabilityAria(day: string, a: DayAvailability, t: Translator<"calendar">): string {
  if (a.state === "location_hours_off") return t("day.ariaLocationOff", { day });
  if (a.state === "master_off") return t("day.ariaMasterOff", { day });
  if (a.state === "open" && a.free.length > 0) return t("day.ariaFree", { day, ranges: a.free.map(rangeLabel).join(", ") });
  return day;
}

export function CalendarScreen() {
  const t = useT("calendar");
  const fmt = useFormat();
  const durationLabel = useDuration();
  const { user } = useAuth();
  const isSpecialist = seesOnlyOwnCalendar(user);
  const canManageAll = accessOf(user).can("calendar.manage", "all");
  // Порожній id = «перший майстер»; specialist бачить лише власний календар.
  const fromLink = useSearchParams().get("specialist") ?? "";
  const [chosenId, setChosenId] = useState<string>(isSpecialist ? (user.specialistId ?? "") : fromLink);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  // Заклад, обраний у календарі (майстер може працювати в кількох): порожній = перший активний заклад майстра.
  const [chosenLoc, setChosenLoc] = useState("");
  const week = useCalendarWeek(chosenId, showCancelled, chosenLoc);
  const data = week.data;
  const masterId = data?.specialistId ?? chosenId;

  const master = data?.masters.find((m) => m.id === masterId);
  // Відсутність майстра на тиждень: смуга на весь день; текст примітки є лише у відповіді для керівника й автора.
  const weekStart = data?.weekStart ?? "";
  const absences = useAbsences(
    { from: weekStart, to: weekStart ? addDaysIso(weekStart, 6) : "", specialistId: masterId },
    !!weekStart && !!masterId,
  );
  const dayAbsences = (d: number): Absence[] => {
    if (!weekStart) return [];
    const day = addDaysIso(weekStart, d);
    return (absences.data ?? []).filter(
      (a) => a.specialistId === masterId && (a.status === "approved" || a.status === "requested") && a.dateFrom <= day && a.dateTo >= day,
    );
  };
  // Закритий день закладу (§17): причину закриття бачать лише керівники.
  const showReason = canEditLocations(user);
  const closedDay = (d: number) => data?.closedDays?.[d] ?? null;
  const avail = data?.availability;
  // Затверджена відсутність блокує день (запит `requested` ні, §13).
  const absentDay = (d: number) => dayAbsences(d).some((a) => a.status === "approved");
  const dayBlocked = (d: number) => !!closedDay(d) || absentDay(d);
  const real = data?.appointments.filter((a) => a.kind !== "break" && a.status !== "cancelled") ?? [];
  const bookedMinutes = real.reduce((s, a) => s + a.durationMinutes, 0);
  const selected = data?.appointments.find((a) => a.id === selectedId && a.kind !== "break") ?? null;

  // Запис у недоступній клітинці лишається видимим із попередженням (F1).
  const outOfHours = (a: Appointment) => {
    if (a.kind === "break" || a.status === "cancelled" || !data) return false;
    const d = dayIndex(a.startsAt, data.weekStart);
    if (d < 0 || d > 6) return false;
    if (dayBlocked(d)) return true;
    return avail ? !bookableAt(avail[d], minutesOfDay(a.startsAt), a.durationMinutes) : false;
  };
  const moveProblem = (startsAt: string, durationMinutes: number): string | null => {
    if (!data || !avail) return null;
    const d = dayIndex(startsAt, data.weekStart);
    if (d < 0 || d > 6) return null; // інший тиждень: перевіряє backend
    if (closedDay(d)) return t("move.problemClosed");
    if (absentDay(d)) return t("move.problemAbsent");
    if (!bookableAt(avail[d], minutesOfDay(startsAt), durationMinutes)) return t("move.problemHours");
    return null;
  };
  // Місткість тижня - з доступних хвилин (графік ∩ години ∩ вихідні ∩ відсутності), не з фіксованих 6×11 годин.
  const capacityMinutes = avail
    ? avail.reduce((sum, day, d) => (dayBlocked(d) ? sum : sum + day.free.reduce((x, f) => x + (f.to - f.from), 0)), 0)
    : 6 * 11 * 60;
  const loadLabel = capacityMinutes > 0 ? `${Math.min(100, Math.round((bookedMinutes / capacityMinutes) * 100))}%` : "—";

  // Діапазон сітки: за графіком/годинами закладу, розширений так, щоб жоден запис не вийшов за межі колонки.
  let startHour = data?.gridStartHour ?? DEFAULT_START_HOUR;
  let endHour = data?.gridEndHour ?? DEFAULT_END_HOUR;
  for (const a of data?.appointments ?? []) {
    startHour = Math.min(startHour, Math.floor(minutesOfDay(a.startsAt) / 60));
    endHour = Math.max(endHour, Math.min(24, Math.ceil((minutesOfDay(a.startsAt) + a.durationMinutes) / 60)));
  }
  const gridHeight = (endHour - startHour) * PX_PER_HOUR;
  const hours: number[] = [];
  for (let h = startHour; h < endHour; h++) hours.push(h);
  const chosenLocationName = data?.locations?.find((l) => l.id === data.locationId)?.name ?? master?.locationName;

  // Підписи днів і тижня - з дати тижня мовою інтерфейсу (API віддає їх лише українською).
  const days = data ? fmt.weekDayLabels(data.weekStart) : [];
  const closedLabel = (d: number) => {
    const c = closedDay(d)!;
    return showReason && c.source === "closure" && c.reason ? t("day.closedReason", { reason: c.reason }) : t("day.closed");
  };
  const absenceText = (a: Absence) => {
    const type = t(`absenceType.${a.type}`);
    return a.status === "requested" ? t("day.request", { type }) : type;
  };
  const absenceAria = (day: string, d: number) => {
    const label = `${day}. ${dayAbsences(d).map(absenceText).join(", ")}`;
    return absentDay(d) ? t("day.slotsUnavailable", { label }) : label;
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={
          <>
            {data ? t("week", { range: fmt.weekRange(data.weekStart) }) : t("weekShort")} · {master ? `${master.name}, ${chosenLocationName}` : "…"}
            {isSpecialist ? null : (
              <>
                {" · "}
                <TextLink href={`/beauty/staff/${masterId}`}>{t("masterProfile")}</TextLink>
              </>
            )}
          </>
        }
        actions={
          isSpecialist ? null : (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("masterGroup")}>
            {data?.masters.map((m) => (
              <Chip
                key={m.id}
                pressed={m.id === masterId}
                onClick={() => {
                  setChosenId(m.id);
                  setChosenLoc("");
                  setSelectedId(null);
                }}
              >
                {m.name} · {m.locationName}
                {m.isActive ? "" : ` · ${t("inactive")}`}
              </Chip>
            ))}
          </div>
          )
        }
      />

      <ul className="flex list-none flex-wrap gap-4 p-0 text-[13px] text-(--muted)" aria-label={t("legend.title")}>
        {(Object.keys(KIND_VIEW) as CalendarKind[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className={`size-3.5 rounded ${KIND_VIEW[k].swatch}`} aria-hidden="true" />
            {t(`kind.${k}`)}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-[#E4E0EC]" style={{ backgroundImage: CLOSED_STRIPES }} aria-hidden="true" />
          {t("legend.closedDay")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-[#E9E6EF]" style={{ backgroundImage: ABSENCE_STRIPES }} aria-hidden="true" />
          {t("legend.absence")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded border border-[#CFC9DD] bg-[#F3F0F8]" style={{ backgroundImage: OFF_DOTS, backgroundSize: "5px 5px" }} aria-hidden="true" />
          {t("legend.masterOff")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-[#D9D3E6]" style={{ backgroundImage: HOURS_LINES }} aria-hidden="true" />
          {t("legend.hoursOff")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded border-2 border-[#C77700] bg-white" aria-hidden="true" />
          {t("legend.outOfHours")}
        </li>
      </ul>

      {data?.locations && data.locations.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("location.group")}>
          <span className="text-sm text-(--muted)">{t("location.label")}</span>
          {data.locations.map((l) => (
            <Chip
              key={l.id}
              variant="soft"
              pressed={l.id === data.locationId}
              onClick={() => {
                setChosenLoc(l.id);
                setSelectedId(null);
              }}
            >
              {l.name}
            </Chip>
          ))}
          {data.otherLocationsCount ? (
            <span className="text-[13px] text-(--muted)">{t("location.otherCount", { count: data.otherLocationsCount })}</span>
          ) : null}
        </div>
      ) : null}

      {data?.availabilityWarning ? (
        <p role="status" data-testid="availability-warning" className="rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">
          {t("availabilityWarning")}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <CheckRow label={t("showCancelled")} checked={showCancelled} onChange={setShowCancelled} />
      </div>

      {master && !master.isActive ? (
        <p role="status" className="rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">
          <strong>{t("inactiveTitle", { name: master.name })}</strong>{" "}
          {master.toMoveCount > 0 ? t("inactiveMove", { count: master.toMoveCount }) : t("inactiveNone")}
        </p>
      ) : null}

      <QueryState isPending={week.isPending} isError={week.isError} onRetry={() => week.refetch()}>
        {data ? (
          <div className="flex flex-wrap items-start gap-6">
            <Card className="flex-[999_1_640px] overflow-x-auto p-4">
              <div className="min-w-[900px]">
                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
                  <div />
                  {days.map((d, i) => (
                    <div key={d} className={`px-1.5 pt-2 pb-3 text-center text-sm font-semibold ${i === 0 ? "text-(--accent)" : ""}`}>
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
                  <div className="relative" style={{ height: gridHeight }} aria-hidden="true">
                    {hours.map((h) => (
                      <div key={h} className="absolute left-0 -translate-y-2 text-xs text-(--muted)" style={{ top: (h - startHour) * PX_PER_HOUR }}>
                        {h}:00
                      </div>
                    ))}
                  </div>
                  {days.map((day, d) => (
                    <div
                      key={day}
                      className="relative border-l border-(--line)"
                      style={{
                        height: gridHeight,
                        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${PX_PER_HOUR - 1}px, #ECE8F2 ${PX_PER_HOUR - 1}px, #ECE8F2 ${PX_PER_HOUR}px)`,
                      }}
                      role="group"
                      data-closed={closedDay(d)?.source}
                      aria-label={
                        closedDay(d)
                          ? t("day.slotsUnavailable", { label: `${day}. ${closedLabel(d)}` })
                          : dayAbsences(d).length
                            ? absenceAria(day, d)
                            : avail
                              ? availabilityAria(day, avail[d], t)
                              : day
                      }
                    >
                      {closedDay(d) ? (
                        <div
                          data-testid="closed-day"
                          className="pointer-events-none absolute inset-0 overflow-hidden bg-[#E4E0EC] px-1.5 py-1 text-[11px] leading-tight font-semibold text-[#3F3A55]"
                          style={{ backgroundImage: CLOSED_STRIPES }}
                        >
                          <span className="block">{t("day.closed")}</span>
                          {showReason && closedDay(d)?.source === "closure" && closedDay(d)?.reason ? (
                            <span className="block font-normal">{closedDay(d)?.reason}</span>
                          ) : null}
                        </div>
                      ) : null}
                      {(closedDay(d) ? [] : dayAbsences(d)).map((a) => {
                        const pending = a.status === "requested";
                        return (
                          <div
                            key={a.id}
                            data-absence={a.status}
                            className={`absolute inset-0 overflow-hidden px-1.5 py-1 text-[11px] leading-tight font-semibold text-[#4A4560] ${
                              pending ? "border-2 border-dashed border-[#6F6985] bg-[#F1EEF6]/80" : "bg-[#E9E6EF]"
                            }`}
                            style={{
                              backgroundImage: pending
                                ? undefined
                                : "repeating-linear-gradient(135deg, transparent 0 8px, rgba(74,69,96,0.12) 8px 10px)",
                            }}
                          >
                            <span className="block">
                              {absenceText(a)}
                            </span>
                            <span className="block font-normal">{pending ? t("day.pending") : t("day.unavailable")}</span>
                            {a.note ? <span className="mt-0.5 block font-normal">{a.note}</span> : null}
                          </div>
                        );
                      })}
                      {avail && !dayBlocked(d) ? <AvailabilityShade day={avail[d]} startHour={startHour} endHour={endHour} /> : null}
                      {data.appointments
                        .filter((a) => dayIndex(a.startsAt, data.weekStart) === d)
                        .map((a) => {
                          const { top, height } = blockGeometry(a, startHour);
                          const warn = outOfHours(a);
                          const gone = a.status === "cancelled";
                          const base = `absolute right-1 left-1 box-border overflow-hidden rounded-lg px-2 py-0.5 text-left text-[11px] leading-tight ${gone ? "bg-[#F4F2F8] text-[#4A4560]" : KIND_VIEW[a.kind].block}`;
                          if (a.kind === "break") {
                            return (
                              <div key={a.id} className={`${base} border-2 border-transparent`} style={{ top, height }}>
                                <span className="block font-semibold">{a.clientName}</span>
                              </div>
                            );
                          }
                          const on = a.id === selectedId;
                          return (
                            <button
                              key={a.id}
                              type="button"
                              aria-pressed={on}
                              aria-label={`${a.clientName}, ${a.serviceName}, ${timeRange(a)}${gone ? t("block.cancelled", { by: cancelledByLabel(a.cancelledBy, t) }) : ""}${a.clientConfirmedAt && !gone ? t("block.confirmed") : ""}${warn ? t("block.warn") : ""}`}
                              onClick={() => {
                                setSelectedId(a.id);
                                setNotice(null);
                              }}
                              data-cancelled={gone ? "true" : undefined}
                              data-out-of-hours={warn ? "true" : undefined}
                              className={`${base} cursor-pointer border-2 ${gone ? "border-dashed" : ""} ${on ? "border-(--accent)" : gone ? "border-[#6F6985]" : warn ? "border-[#C77700]" : "border-transparent"}`}
                              style={{ top, height }}
                            >
                              {warn ? (
                                <span aria-hidden="true" title={t("block.warnTitle")} className="absolute top-0 right-1 text-xs font-bold text-[#C77700]">
                                  !
                                </span>
                              ) : null}
                              <span className={`block font-semibold ${gone ? "line-through" : ""}`}>{a.clientName}</span>
                              <span className="block">
                                {timeRange(a)} · {durationLabel(a.durationMinutes)}
                              </span>
                              <span className="block truncate">{gone ? cancelledByShort(a.cancelledBy, t) : a.serviceName}</span>
                              {a.clientConfirmedAt && !gone ? (
                                <span data-testid="block-confirmed" title={t("block.confirmedTitle")} className="absolute right-1 bottom-0.5 text-xs font-bold">
                                  <span aria-hidden="true">✓</span>
                                  <span className="sr-only">{t("block.confirmedSr")}</span>
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
              <Card as="div" className="flex flex-col gap-2.5">
                <h2 className="text-lg font-semibold">{t("panel.title")}</h2>
                {notice ? (
                  <p role="status" className="rounded-xl bg-[#DDF3E6] px-3 py-2 text-sm text-[#145A32]">
                    {notice}
                  </p>
                ) : null}
                {selected ? (
                  <AppointmentPanel
                    key={selected.id}
                    appt={selected}
                    dayLabel={days[dayIndex(selected.startsAt, data.weekStart)] ?? ""}
                    moveProblem={moveProblem}
                    outOfHours={outOfHours(selected)}
                    canChangeStatus={canManageAll || selected.specialistId === user.specialistId}
                    onStatusChanged={(message) => setNotice(message)}
                    onMoved={(newStart) => {
                      setSelectedId(null);
                      setNotice(t("notice.moved", { date: fmt.dateTime(newStart) }));
                    }}
                    onCancelled={(refund) => {
                      setSelectedId(null);
                      setNotice(t("notice.cancelled", { amount: fmt.money(refund) }));
                    }}
                  />
                ) : (
                  <div className="text-sm text-(--muted)">{t("panel.empty")}</div>
                )}
              </Card>
              <Card as="div" className="flex flex-col gap-2">
                <h2 className="text-lg font-semibold">{t("stats.title")}</h2>
                <div className="flex justify-between text-sm"><span className="text-(--muted)">{t("stats.visits")}</span><span className="font-semibold">{real.length}</span></div>
                <div className="flex justify-between text-sm"><span className="text-(--muted)">{t("stats.promo")}</span><span className="font-semibold">{real.filter((a) => a.kind === "promo").length}</span></div>
                <div className="flex justify-between text-sm"><span className="text-(--muted)">{t("stats.load")}</span><span className="font-semibold">{loadLabel}</span></div>
              </Card>
            </aside>
          </div>
        ) : null}
      </QueryState>
    </>
  );
}
