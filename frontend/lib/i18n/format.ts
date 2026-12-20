/**
 * Єдина точка форматування адмінки (ADR-030 §2.3). Чисті функції з явним контекстом.
 * Рядків `uk-UA`/`pl-PL`, `₴` та `zł` поза цим модулем і `config.ts` бути не повинно.
 */
import { DEFAULT_CURRENCY, FALLBACK_TIME_ZONE, INTL_LOCALE, type Currency, type Locale } from "./config";

export type FormatContext = { locale: Locale; currency?: Currency; currencyDisplay?: "code"; timeZone?: string };

const MINUS = "−";
const DASH = "—";

/** NBSP / вузький NBSP -> звичайний пробіл. Єдине місце: вигляд не залежить від версії ICU. */
export const normalizeSpaces = (s: string): string => s.replace(/[  ]/g, " ");

const cache = new Map<string, unknown>();
function memo<T>(kind: string, locale: Locale, opts: object, make: (intl: string) => T): T {
  const key = `${kind}|${locale}|${JSON.stringify(opts)}`;
  let v = cache.get(key) as T | undefined;
  if (!v) {
    v = make(INTL_LOCALE[locale]);
    cache.set(key, v);
  }
  return v;
}
const nf = (locale: Locale, o: Intl.NumberFormatOptions) => memo("n", locale, o, (l) => new Intl.NumberFormat(l, o));
const dtf = (locale: Locale, o: Intl.DateTimeFormatOptions) => memo("d", locale, o, (l) => new Intl.DateTimeFormat(l, o));

const utcMs = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));
const addDays = (ymd: string, n: number) => new Date(utcMs(ymd) + n * 86_400_000).toISOString().slice(0, 10);
const upperFirst = (locale: Locale, s: string) => s.replace(/^./, (c) => c.toLocaleUpperCase(INTL_LOCALE[locale]));

function moneyFormat(ctx: FormatContext, fraction: { min: number; max: number }) {
  return nf(ctx.locale, {
    style: "currency",
    currency: ctx.currency ?? DEFAULT_CURRENCY,
    currencyDisplay: ctx.currencyDisplay ?? "narrowSymbol",
    minimumFractionDigits: fraction.min,
    maximumFractionDigits: fraction.max,
  });
}

/** 900 -> «900 ₴» (uk/UAH), «900 zł» (pl/PLN). Дробова частина лише коли є (як `toLocaleString`). */
export function money(ctx: FormatContext, n: number): string {
  return normalizeSpaces(moneyFormat(ctx, { min: 0, max: 3 }).format(n));
}

/** Копійки лише коли вони є (§24.5): 900 -> «900 ₴», 111.1 -> «111,10 ₴». Мінус - U+2212. */
export function moneyExact(ctx: FormatContext, n: number): string {
  const cents = Math.round(Math.abs(n) * 100);
  const body = cents % 100 === 0 ? money(ctx, cents / 100) : normalizeSpaces(moneyFormat(ctx, { min: 2, max: 2 }).format(cents / 100));
  return n < 0 && cents > 0 ? `${MINUS}${body}` : body;
}

/** Сума або `fallback` («—»), коли поле відсутнє через права: відсутнє не дорівнює 0. */
export function moneyOrDash(ctx: FormatContext, n: number | null | undefined, fallback = DASH): string {
  return typeof n === "number" && Number.isFinite(n) ? money(ctx, n) : fallback;
}

export function number(ctx: FormatContext, n: number, o: Intl.NumberFormatOptions = {}): string {
  return normalizeSpaces(nf(ctx.locale, o).format(n)).replace("-", MINUS);
}

/** Відсоток із контракту (42.5) -> «42,5%»; `null` -> «—». */
export function percent(ctx: FormatContext, v: number | null | undefined): string {
  return v == null ? DASH : `${nf(ctx.locale, { maximumFractionDigits: 1 }).format(v).replace("-", MINUS)}%`;
}

/** «5 жовт.» з календарної дати `YYYY-MM-DD` (форматується в UTC: це дата, не момент). */
export function shortDate(ctx: FormatContext, ymd: string): string {
  return dtf(ctx.locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(utcMs(ymd));
}

/** Календарна дата `YYYY-MM-DD` з довільними полями (UTC: це дата, не момент). */
export function calendarDate(ctx: FormatContext, ymd: string, o: Intl.DateTimeFormatOptions): string {
  return dtf(ctx.locale, { ...o, timeZone: "UTC" }).format(utcMs(ymd));
}

export function dateRange(ctx: FormatContext, from: string, to: string): string {
  return from === to ? shortDate(ctx, from) : `${shortDate(ctx, from)} – ${shortDate(ctx, to)}`;
}

const HAS_OFFSET = /(Z|[+-]\d{2}:\d{2})$/;

function zonedParts(d: Date, timeZone: string): Record<string, string> {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
}

/**
 * «5 жовт., 10:30». Рядок із Z/зсувом - момент часу: форматується в зоні закладу (`timeZone`, інакше
 * `ctx.timeZone`, інакше `FALLBACK_TIME_ZONE`). Локальний `YYYY-MM-DDTHH:mm` - як є.
 */
export function dateTimeLabel(ctx: FormatContext, startsAt: string, timeZone?: string): string {
  if (HAS_OFFSET.test(startsAt)) {
    const d = new Date(startsAt);
    if (!Number.isNaN(d.getTime())) {
      let p: Record<string, string>;
      try {
        p = zonedParts(d, timeZone ?? ctx.timeZone ?? FALLBACK_TIME_ZONE);
      } catch {
        p = zonedParts(d, FALLBACK_TIME_ZONE);
      }
      return `${shortDate(ctx, `${p.year}-${p.month}-${p.day}`)}, ${p.hour}:${p.minute}`;
    }
  }
  return `${shortDate(ctx, startsAt.slice(0, 10))}, ${startsAt.slice(11, 16)}`;
}

/** Підписи 7 днів тижня «Пн 26» від понеділка `weekStart` (перший день тижня - пн для обох мов). */
export function weekDayLabels(ctx: FormatContext, weekStart: string): string[] {
  const f = dtf(ctx.locale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => {
    const ymd = addDays(weekStart, i);
    return `${upperFirst(ctx.locale, f.format(utcMs(ymd)))} ${+ymd.slice(8, 10)}`;
  });
}

/** «26 жовтня – 1 листопада» (слово «Тиждень» додає виклик зі словника). */
export function weekRange(ctx: FormatContext, weekStart: string): string {
  const f = dtf(ctx.locale, { day: "numeric", month: "long", timeZone: "UTC" });
  return `${f.format(utcMs(weekStart))} – ${f.format(utcMs(addDays(weekStart, 6)))}`;
}

/** Відносний час («учора», «за 2 дні»). */
export function relative(ctx: FormatContext, value: number, unit: Intl.RelativeTimeFormatUnit): string {
  return memo("r", ctx.locale, { numeric: "auto" }, (l) => new Intl.RelativeTimeFormat(l, { numeric: "auto" })).format(value, unit);
}

/** Порівняння імен з урахуванням локалі (ą, ł, ś у pl). */
export function collator(ctx: FormatContext): Intl.Collator {
  return memo("c", ctx.locale, {}, (l) => new Intl.Collator(l));
}

/** Прив'язка функцій до контексту (для `useFormat`). */
export function createFormatter(ctx: FormatContext) {
  return {
    locale: ctx.locale,
    currency: ctx.currency ?? DEFAULT_CURRENCY,
    timeZone: ctx.timeZone ?? FALLBACK_TIME_ZONE,
    money: (n: number) => money(ctx, n),
    moneyExact: (n: number) => moneyExact(ctx, n),
    moneyOrDash: (n: number | null | undefined, fallback?: string) => moneyOrDash(ctx, n, fallback),
    number: (n: number, o?: Intl.NumberFormatOptions) => number(ctx, n, o),
    percent: (v: number | null | undefined) => percent(ctx, v),
    shortDate: (ymd: string) => shortDate(ctx, ymd),
    calendarDate: (ymd: string, o: Intl.DateTimeFormatOptions) => calendarDate(ctx, ymd, o),
    dateRange: (from: string, to: string) => dateRange(ctx, from, to),
    dateTime: (startsAt: string, timeZone?: string) => dateTimeLabel(ctx, startsAt, timeZone),
    weekDayLabels: (weekStart: string) => weekDayLabels(ctx, weekStart),
    weekRange: (weekStart: string) => weekRange(ctx, weekStart),
    relative: (value: number, unit: Intl.RelativeTimeFormatUnit) => relative(ctx, value, unit),
    collator: () => collator(ctx),
  };
}
export type Formatter = ReturnType<typeof createFormatter>;
