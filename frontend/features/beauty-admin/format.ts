/**
 * Форматування сум, тривалості й часу для UI адмінки. Тонкий адаптер над `@/lib/i18n/format` (uk/UAH) на час
 * міграції (ADR-030 §2.3): видалити, коли мігрує останній споживач.
 */
import { activeMoney } from "@/lib/i18n/currency";
import * as fmt from "@/lib/i18n/format";

const UK = { locale: "uk" } as const;
const ukMoney = () => ({ ...UK, ...activeMoney() });

export const money = (n: number): string => fmt.money(ukMoney(), n);

export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} г` : "", m ? `${m} хв` : ""].filter(Boolean).join(" ");
}

export function clock(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

/** Хвилини від початку доби з `YYYY-MM-DDTHH:mm`. */
export function minutesOfDay(startsAt: string): number {
  const [h, m] = startsAt.slice(11, 16).split(":").map(Number);
  return h * 60 + m;
}

/** Індекс дня (0 = пн) відносно понеділка тижня `weekStart` (`YYYY-MM-DD`). */
export function dayIndex(startsAt: string, weekStart: string): number {
  const day = Date.UTC(+startsAt.slice(0, 4), +startsAt.slice(5, 7) - 1, +startsAt.slice(8, 10));
  const start = Date.UTC(+weekStart.slice(0, 4), +weekStart.slice(5, 7) - 1, +weekStart.slice(8, 10));
  return Math.round((day - start) / 86_400_000);
}

export function initials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);
}

const UTC = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));

/** `YYYY-MM-DD` у локальній зоні браузера. */
export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function addDaysIso(ymd: string, n: number): string {
  return new Date(UTC(ymd) + n * 86_400_000).toISOString().slice(0, 10);
}

/** «5 жовт.» з `YYYY-MM-DD`. */
export const shortDate = (ymd: string): string => fmt.shortDate(UK, ymd);

export const dateRangeLabel = (from: string, to: string): string => fmt.dateRange(UK, from, to);

/**
 * Гроші з копійками лише коли вони є (§24.5: суми `decimal(12,2)`): 900 -> «900 ₴», 111.1 -> «111,10 ₴».
 * Мінус - U+2212, щоб вигляд не залежав від версії ICU.
 */
export const moneyExact = (n: number): string => fmt.moneyExact(ukMoney(), n);

/** Відсоток із контракту (число 42.5) -> «42,5%»; `null` -> «—». */
export const percentValue = (v: number | null | undefined): string => fmt.percent(UK, v);

const COMPLETED_FORMS = ["завершений запис", "завершені записи", "завершених записів"] as const;
/** «1 завершений запис» / «2 завершені записи» / «5 завершених записів» (лише слово, без числа). */
export function completedWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? COMPLETED_FORMS[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? COMPLETED_FORMS[1] : COMPLETED_FORMS[2];
}
