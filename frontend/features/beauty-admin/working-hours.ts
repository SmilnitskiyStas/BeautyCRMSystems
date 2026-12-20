import type { Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { TimeInterval, Weekday, WorkingHours } from "./types";

/** Формат `working_hours` з контракту §9: `{"mon":[{"from":"09:00","to":"18:00"}], ...}`; відсутній день = вихідний. */
export const WEEKDAYS: { key: Weekday }[] = [
  { key: "mon" },
  { key: "tue" },
  { key: "wed" },
  { key: "thu" },
  { key: "fri" },
  { key: "sat" },
  { key: "sun" },
];

export const DEFAULT_INTERVAL: TimeInterval = { from: "09:00", to: "18:00" };
/** Як у backend (§13): не більше 8 інтервалів на день. */
export const MAX_INTERVALS_PER_DAY = 8;

/**
 * Шаблон нового графіка: усі 7 днів 09:00-18:00 (§17). Вихідні задає заклад (closedWeekdays/closures), а не відсутність
 * ключа `sun` у графіку; незручні дні майстер знімає вручну.
 */
export const defaultHours = (): WorkingHours =>
  Object.fromEntries(WEEKDAYS.map((d) => [d.key, [{ ...DEFAULT_INTERVAL }]])) as WorkingHours;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Помилка для одного дня або `null`. */
export function validateDay(intervals: TimeInterval[] | undefined, t: Translator<"staff"> = ukT("staff")): string | null {
  if (!intervals || intervals.length === 0) return null;
  if (intervals.length > MAX_INTERVALS_PER_DAY) return t("hours.tooMany", { max: MAX_INTERVALS_PER_DAY });
  for (const i of intervals) {
    if (!TIME.test(i.from) || !TIME.test(i.to)) return t("hours.format");
    if (i.from >= i.to) return t("hours.order");
  }
  const sorted = [...intervals].sort((a, b) => a.from.localeCompare(b.from));
  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].from < sorted[k - 1].to) return t("hours.overlap");
  }
  return null;
}

export function validateHours(h: WorkingHours, t: Translator<"staff"> = ukT("staff")): Partial<Record<Weekday, string>> {
  const errors: Partial<Record<Weekday, string>> = {};
  for (const d of WEEKDAYS) {
    const e = validateDay(h[d.key], t);
    if (e) errors[d.key] = e;
  }
  return errors;
}

/** Прибирає порожні дні й сортує інтервали — те, що йде в API. */
export function normalizeHours(h: WorkingHours): WorkingHours {
  const out: WorkingHours = {};
  for (const d of WEEKDAYS) {
    const list = h[d.key];
    if (list && list.length > 0) out[d.key] = [...list].sort((a, b) => a.from.localeCompare(b.from)).map(({ from, to }) => ({ from, to }));
  }
  return out;
}

export const hasWorkingDays = (h: WorkingHours) => WEEKDAYS.some((d) => (h[d.key]?.length ?? 0) > 0);

/** «Пн–Пт 09:00–18:00; Сб 10:00–15:00» або «Немає робочих днів». */
export function summarizeHours(h: WorkingHours, t: Translator<"staff"> = ukT("staff")): string {
  const parts = WEEKDAYS.filter((d) => (h[d.key]?.length ?? 0) > 0).map(
    (d) => `${t(`weekdayShort.${d.key}`)} ${h[d.key]!.map((i) => `${i.from}–${i.to}`).join(", ")}`,
  );
  return parts.length ? parts.join("; ") : t("hours.noDays");
}
