import type { SeriesGranularity, SeriesPoint } from "../types";
import { UK_ANALYTICS, type AnalyticsText } from "./text";

/** Підписи осі графіка динаміки за гранулярністю (§19.2): сервер `label` не віддає, підпис формує клієнт. */

const dm = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;

export function pointLabel(p: Pick<SeriesPoint, "from" | "to">, g: SeriesGranularity, { fmt }: AnalyticsText = UK_ANALYTICS): string {
  if (g === "month") return `${fmt.calendarDate(p.from, { month: "short" })} ${p.from.slice(0, 4)}`;
  if (g === "week" && p.from !== p.to) return `${dm(p.from)}–${dm(p.to)}`;
  return dm(p.from);
}

/** Повний підпис для зчитувачів з екрана: «5 жовт. – 11 жовт.», «жовтень 2026». */
export function pointFullLabel(p: Pick<SeriesPoint, "from" | "to">, g: SeriesGranularity, { fmt }: AnalyticsText = UK_ANALYTICS): string {
  if (g === "month") return fmt.calendarDate(p.from, { month: "long", year: "numeric" }).replace(/\s?р\.$/, "");
  return fmt.dateRange(p.from, p.to);
}

/** Тисячі (гривень, злотих) для підпису стовпця: 4,2 / 38 / 1 204. */
export function thousands(revenue: number, { fmt }: AnalyticsText = UK_ANALYTICS): string {
  const k = revenue / 1000;
  return fmt.number(k, { maximumFractionDigits: k < 100 ? 1 : 0 });
}

/** Заголовок панелі деталей (§24.8.1): «Деталі дня пт, 24.10» / «Деталі тижня 27.10–02.11» / «Деталі місяця жовтень». */
export function detailsTitle(p: Pick<SeriesPoint, "from" | "to">, g: SeriesGranularity, { t, fmt }: AnalyticsText = UK_ANALYTICS): string {
  if (g === "month") return t("detailsTitle.month", { month: fmt.calendarDate(p.from, { month: "long" }) });
  if (g === "week") return t("detailsTitle.week", { range: p.from === p.to ? dm(p.from) : `${dm(p.from)}–${dm(p.to)}` });
  return t("detailsTitle.day", { day: `${fmt.calendarDate(p.from, { weekday: "short" })}, ${dm(p.from)}` });
}
