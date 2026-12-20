import type { Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { ReminderMethod } from "./types";

/** Дозволені точки нагадування, хвилини до візиту (§22.3 CHECK `<@ '{60,120,1440}'`). */
export const REMINDER_OFFSETS = [60, 120, 1440] as const;
export type ReminderOffset = (typeof REMINDER_OFFSETS)[number];

export function offsetLabel(minutes: number, t: Translator<"calendar"> = ukT("calendar")): string {
  return minutes % 60 === 0 ? t("offset.hours", { hours: minutes / 60 }) : t("offset.minutes", { minutes });
}

/** Унікальні значення за зростанням (застосунок нормалізує масив, §22.3). */
export const normalizeOffsets = (list: number[]): number[] => [...new Set(list)].sort((a, b) => a - b);

/** «за 2 год і за 24 год». */
export function offsetsText(offsets: number[], t: Translator<"calendar"> = ukT("calendar")): string {
  const parts = normalizeOffsets(offsets).map((o) => offsetLabel(o, t));
  if (parts.length <= 1) return parts.join("");
  return t("offset.and", { head: parts.slice(0, -1).join(", "), last: parts[parts.length - 1] });
}

/** Одним рядком: «Telegram: за 2 год і за 24 год», «Дзвінок: за 24 год», «Не нагадувати». */
export function reminderLine(method: ReminderMethod | "auto", offsets: number[], t: Translator<"calendar"> = ukT("calendar")): string {
  if (method === "none" || offsets.length === 0) return t("line.none");
  return t(`line.${method}`, { offsets: offsetsText(offsets, t) });
}

/** Правила §22.6.1: `none` - без точок; `telegram` - 1..3 з дозволених; `call` - рівно одна. Повертає код або `null`. */
export function validateOffsets(method: ReminderMethod, offsets: number[]): "invalid_offsets" | null {
  const list = normalizeOffsets(offsets);
  if (list.some((o) => !(REMINDER_OFFSETS as readonly number[]).includes(o))) return "invalid_offsets";
  if (method === "none") return list.length === 0 ? null : "invalid_offsets";
  if (method === "call") return list.length === 1 ? null : "invalid_offsets";
  return list.length >= 1 && list.length <= 3 ? null : "invalid_offsets";
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));

/** Години тиші (§22.6.4): `HH:mm`, початок ≠ кінець, тривалість ≤ 12 год (через північ теж). */
export function validateQuietHours(start: string, end: string): boolean {
  if (!HHMM.test(start) || !HHMM.test(end) || start === end) return false;
  const len = (toMin(end) - toMin(start) + 1440) % 1440;
  return len <= 720;
}
