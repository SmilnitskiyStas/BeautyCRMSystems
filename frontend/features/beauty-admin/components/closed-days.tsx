"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useLocale, useT } from "@/lib/i18n";
import { INTL_LOCALE, type Locale } from "@/lib/i18n/config";
import { MAX_CLOSURE_REASON, validateClosure } from "../closed-days";
import { addDaysIso, todayIso } from "../format";
import { useAddClosure, useClosures, useDeleteClosure, useSetClosedWeekdays } from "../hooks/use-beauty-admin";
import type { BeautyLocation, ClosedDayConflict, ClosureInput, LocationClosure, Weekday } from "../types";
import { WEEKDAYS } from "../working-hours";
import { CheckRow, ErrorBanner, SuccessBanner } from "./staff-parts";
import { FIELD_INPUT, FIELD_LABEL, PrimaryButton, SecondaryButton } from "./ui";

/** Бекенд просить явного підтвердження: на нові вихідні є активні записи (§17). */
export const isConfirmNeeded = (e: unknown): e is BeautyApiError =>
  e instanceof BeautyApiError && e.status === 409 && e.code === "has_appointments_on_closed_days";

const fullDate = (ymd: string, locale: Locale) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString(INTL_LOCALE[locale], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const closureRangeLabel = (c: Pick<LocationClosure, "dateFrom" | "dateTo">, locale: Locale = "uk") =>
  c.dateFrom === c.dateTo ? fullDate(c.dateFrom, locale) : `${fullDate(c.dateFrom, locale)} – ${fullDate(c.dateTo, locale)}`;

/**
 * Діалог підтвердження: список активних записів на днях, що стають вихідними. Записи НЕ скасовуються автоматично -
 * адміністратор переносить їх сам. Фокус переходить на заголовок, щоб скрінрідер зачитав діалог.
 */
export function ClosedDaysConflictDialog({
  conflicts,
  timezone,
  busy,
  onConfirm,
  onCancel,
  description,
  confirmLabel,
  listLabel,
}: {
  conflicts: ClosedDayConflict[];
  timezone?: string;
  /** Тексти параметризовані: той самий діалог показує і конфлікти годин роботи закладу (§18.1). */
  description?: string;
  confirmLabel?: string;
  listLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT("locations");
  const tc = useT("common");
  const fmt = useFormat();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      className="flex flex-col gap-3 rounded-xl bg-[#FFF1CC] p-4 text-[#5C3900]"
    >
      <h4 id={`${id}-title`} ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
        {t("conflict.title", { count: conflicts.length })}
      </h4>
      <p id={`${id}-desc`} className="text-sm">
        {description ?? t("conflict.description")}
      </p>
      {conflicts.length > 0 ? (
        <ul className="m-0 flex max-h-64 list-none flex-col gap-1.5 overflow-y-auto p-0 text-sm" aria-label={listLabel ?? t("conflict.list")}>
          {conflicts.map((c) => (
            <li key={c.appointmentId} className="rounded-lg bg-white/70 px-3 py-2">
              <span className="font-semibold">{fmt.dateTime(c.startsAt, timezone)}</span>
              {" · "}
              {c.serviceName}
              {c.specialistName ? <> · {c.specialistName}</> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton disabled={busy} onClick={onConfirm}>
          {busy ? t("saving") : (confirmLabel ?? t("conflict.confirm"))}
        </PrimaryButton>
        <SecondaryButton disabled={busy} onClick={onCancel}>
          {tc("actions.cancel")}
        </SecondaryButton>
      </div>
    </div>
  );
}

type Pending =
  | { kind: "weekdays"; weekdays: Weekday[]; conflicts: ClosedDayConflict[] }
  | { kind: "closure"; input: ClosureInput; conflicts: ClosedDayConflict[] };

const sameSet = (a: Weekday[], b: Weekday[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Блок «Вихідні дні» закладу (§17): перемикачі днів тижня + закриття на дати.
 * `canEdit` - owner/admin; `showReason` - причину закриття бачать лише керівники (specialist читає без неї).
 */
export function ClosedDaysSection({
  location,
  canEdit,
  showReason,
  className = "border-t border-(--line) pt-4",
}: {
  location: BeautyLocation;
  canEdit: boolean;
  showReason: boolean;
  /** Обрамлення секції: у картці закладу - верхня риска, на сторінці закладу (власна картка) - порожньо. */
  className?: string;
}) {
  const t = useT("locations");
  const ts = useT("staff");
  const tc = useT("common");
  const errorText = useErrorText();
  const locale = useLocale();
  const saved = useMemo(() => location.closedWeekdays ?? [], [location.closedWeekdays]);
  const [draft, setDraft] = useState<Weekday[] | null>(null);
  const current = draft ?? saved;
  const dirty = draft !== null && !sameSet(draft, saved);

  const setWeekdays = useSetClosedWeekdays(location.id);
  const addClosure = useAddClosure(location.id);
  const delClosure = useDeleteClosure(location.id);

  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const range = useMemo(() => {
    const from = todayIso();
    return { from, to: addDaysIso(from, 365) };
  }, []);
  const closures = useClosures(location.id, range);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const ids = useId();

  const toggle = (day: Weekday, on: boolean) => {
    setNotice(null);
    setError(null);
    setDraft(on ? [...new Set([...current, day])] : current.filter((d) => d !== day));
  };

  async function applyWeekdays(weekdays: Weekday[], confirm: boolean) {
    setError(null);
    setNotice(null);
    try {
      await setWeekdays.mutateAsync({ weekdays, confirm });
      setDraft(null);
      setPending(null);
      setNotice(t("closed.weekdaysSaved"));
    } catch (e) {
      if (isConfirmNeeded(e)) setPending({ kind: "weekdays", weekdays, conflicts: e.conflicts ?? [] });
      else {
        setPending(null);
        setError(errorText.error(e, t("closed.weekdaysFailed")));
      }
    }
  }

  async function applyClosure(input: ClosureInput) {
    setError(null);
    setNotice(null);
    try {
      await addClosure.mutateAsync(input);
      setPending(null);
      setFrom("");
      setTo("");
      setReason("");
      setNotice(t("closed.added"));
    } catch (e) {
      if (isConfirmNeeded(e)) setPending({ kind: "closure", input: { ...input, confirm: true }, conflicts: e.conflicts ?? [] });
      else {
        setPending(null);
        setError(errorText.error(e, t("closed.addFailed")));
      }
    }
  }

  function submitClosure(e: FormEvent) {
    e.preventDefault();
    const input: ClosureInput = { dateFrom: from, dateTo: to || from, reason: reason.trim() || undefined };
    const problem = validateClosure(input, t);
    setFormError(problem);
    if (problem) return;
    void applyClosure(input);
  }

  async function remove(c: LocationClosure) {
    setError(null);
    setNotice(null);
    try {
      await delClosure.mutateAsync(c.id);
      setNotice(t("closed.removed"));
    } catch (e) {
      setError(errorText.error(e, t("closed.removeFailed")));
    }
  }

  const busy = setWeekdays.isPending || addClosure.isPending;
  const list = [...(closures.data ?? [])].sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));

  return (
    <section aria-labelledby={`${ids}-h`} className={`flex min-w-0 flex-col gap-4 ${className}`}>
      <h3 id={`${ids}-h`} className="text-sm font-semibold">
        {t("closed.title")}
      </h3>

      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" disabled={!canEdit}>
        <legend className="mb-1 text-[13px] font-semibold">{t("closed.weekly")}</legend>
        <p className="text-[13px] text-(--muted)">
          {t("closed.weeklyHint")}
        </p>
        {/* Адаптивна сітка за шириною самого контейнера: підпис «Понеділок» не налазить на сусідній чекбокс (320-1280 px). */}
        <div className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr))" }}>
          {WEEKDAYS.map((d) => (
            <CheckRow
              key={d.key}
              label={ts(`weekday.${d.key}`)}
              checked={current.includes(d.key)}
              disabled={!canEdit}
              onChange={(on) => toggle(d.key, on)}
            />
          ))}
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <PrimaryButton disabled={!dirty || busy} onClick={() => void applyWeekdays(current, false)}>
              {setWeekdays.isPending && !pending ? t("saving") : t("closed.save")}
            </PrimaryButton>
            {dirty ? (
              <SecondaryButton
                onClick={() => {
                  setDraft(null);
                  setPending((p) => (p?.kind === "weekdays" ? null : p));
                }}
              >
                {t("discardChanges")}
              </SecondaryButton>
            ) : null}
          </div>
        ) : null}
      </fieldset>

      {pending?.kind === "weekdays" ? (
        <ClosedDaysConflictDialog
          conflicts={pending.conflicts}
          timezone={location.timezone}
          busy={setWeekdays.isPending}
          onConfirm={() => void applyWeekdays(pending.weekdays, true)}
          onCancel={() => {
            setPending(null);
            setDraft(null);
          }}
        />
      ) : null}

      <div className="flex flex-col gap-2">
        <h4 className="text-[13px] font-semibold">{t("closed.byDates")}</h4>
        {closures.isError ? <ErrorBanner>{t("closed.loadFailed")}</ErrorBanner> : null}
        {closures.isPending ? (
          <p className="text-sm text-(--muted)">{tc("states.loading")}</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-(--muted)">{t("closed.empty")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("closed.listAria", { name: location.name })}>
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--page) px-3 py-2 text-sm">
                <span className="min-w-0 break-words">
                  <span className="font-semibold">{closureRangeLabel(c, locale)}</span>
                  {showReason && c.reason ? <span className="text-(--muted)"> · {c.reason}</span> : null}
                </span>
                {canEdit ? (
                  <SecondaryButton
                    aria-label={t("closed.deleteAria", { range: closureRangeLabel(c, locale) })}
                    disabled={delClosure.isPending}
                    onClick={() => void remove(c)}
                  >
                    {tc("actions.delete")}
                  </SecondaryButton>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {canEdit ? (
        <form onSubmit={submitClosure} noValidate className="flex flex-col gap-3" aria-label={t("closed.addLabel")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${ids}-from`} className={FIELD_LABEL}>
                {t("closed.from")}<span aria-hidden="true"> *</span>
              </label>
              <input
                id={`${ids}-from`}
                type="date"
                required
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (!to || to < e.target.value) setTo(e.target.value);
                  setFormError(null);
                }}
                className={FIELD_INPUT}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${ids}-to`} className={FIELD_LABEL}>
                {t("closed.to")}<span aria-hidden="true"> *</span>
              </label>
              <input
                id={`${ids}-to`}
                type="date"
                required
                min={from || undefined}
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setFormError(null);
                }}
                className={FIELD_INPUT}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-reason`} className={FIELD_LABEL}>
              {t("closed.reason")}
            </label>
            <input
              id={`${ids}-reason`}
              type="text"
              maxLength={MAX_CLOSURE_REASON}
              autoComplete="off"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-describedby={`${ids}-reason-count`}
              className={FIELD_INPUT}
            />
            <span id={`${ids}-reason-count`} className="text-[13px] text-(--muted)">
              {t("closed.reasonHint", { used: reason.length, max: MAX_CLOSURE_REASON })}
            </span>
          </div>
          {formError ? <ErrorBanner>{formError}</ErrorBanner> : null}
          <div>
            <PrimaryButton type="submit" disabled={busy}>
              {addClosure.isPending && !pending ? t("closed.adding") : t("closed.add")}
            </PrimaryButton>
          </div>
        </form>
      ) : null}

      {pending?.kind === "closure" ? (
        <ClosedDaysConflictDialog
          conflicts={pending.conflicts}
          timezone={location.timezone}
          busy={addClosure.isPending}
          onConfirm={() => void applyClosure(pending.input)}
          onCancel={() => setPending(null)}
        />
      ) : null}

      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {notice ? <SuccessBanner>{notice}</SuccessBanner> : null}
    </section>
  );
}
