import type { AppointmentSource, BreakdownPayment, BreakdownSource, NetworkBreakdown, NetworkSeries, PaymentMethod, SeriesPoint } from "../types";
import { money, moneyExact } from "../format";
import { thousands } from "./series";

/** Похідні величини екрана «Аналітика» з `NetworkBreakdown` і `NetworkSeries`: чисті функції, без запитів. */

export const SOURCE_LABEL: Record<AppointmentSource, string> = { admin: "Адмін", online: "Онлайн-запис", telegram: "Telegram", instagram: "Instagram" };
/** Кольори сегментів донату: токени Atelier (контраст ≥ 3:1 до білого для графіки). */
export const SOURCE_COLOR: Record<AppointmentSource, string> = { admin: "var(--accent)", online: "var(--secondary)", telegram: "var(--cat-blue)", instagram: "var(--cat-rose)" };
export const PAYMENT_LABEL: Record<PaymentMethod, string> = { card: "Картка", cash: "Готівка" };

/** Частка 0..1; при нульовому знаменнику 0. */
export const share = (v: number, total: number): number => (total > 0 ? v / total : 0);
/** Ціле число відсотків для підписів: «34%». */
export const pctText = (s: number): string => `${Math.round(s * 100)}%`;

export interface CategoryRow {
  category: string | null;
  label: string;
  revenue: number;
  completed: number;
  share: number;
}

export function categoryRows(b: NetworkBreakdown): CategoryRow[] {
  const total = b.categories.reduce((a, c) => a + c.revenue, 0);
  return [...b.categories]
    .sort((a, c) => c.revenue - a.revenue)
    .map((c) => ({ category: c.category, label: c.category?.trim() || "Без категорії", revenue: c.revenue, completed: c.completed, share: share(c.revenue, total) }));
}

export interface SourceRow extends BreakdownSource {
  share: number;
}

/** Лише джерела з записами (нульові в донат не потрапляють). */
export function sourceRows(b: NetworkBreakdown): SourceRow[] {
  const total = b.sources.reduce((a, s) => a + s.appointments, 0);
  return b.sources.filter((s) => s.appointments > 0).sort((a, c) => c.appointments - a.appointments).map((s) => ({ ...s, share: share(s.appointments, total) }));
}

export interface PaymentRow extends BreakdownPayment {
  share: number;
}

/** Частка способу оплати рахується від виручки; порожньо, якщо завершених оплат немає. */
export function paymentRows(b: NetworkBreakdown): PaymentRow[] {
  const total = b.payments.reduce((a, p) => a + p.revenue, 0);
  if (b.payments.every((p) => p.completed === 0)) return [];
  return b.payments.map((p) => ({ ...p, share: share(p.revenue, total) }));
}

/** Донат у SVG: сегменти по колу довжиною 100 (r = 100/2π), кожен зі зсувом попередніх. */
export function donutSegments(rows: { share: number }[]): { dash: number; offset: number }[] {
  let acc = 0;
  return rows.map((r) => {
    const dash = r.share * 100;
    const seg = { dash, offset: -acc };
    acc += dash;
    return seg;
  });
}

// ---------- графік динаміки ----------

export type ChartMetric = "revenue" | "appointments" | "avg" | "net";

export const METRIC_LABEL: Record<ChartMetric, string> = { revenue: "Виручка", appointments: "Записи", avg: "Середній чек", net: "Чистий дохід" };

/** Чи віддав backend чистий дохід по точках (§24.6.2): інакше метрики «Чистий дохід» немає. */
export const hasNetIncome = (series: NetworkSeries): boolean => series.points.some((p) => p.netIncome !== undefined);

export function metricValue(p: SeriesPoint, m: ChartMetric): number {
  switch (m) {
    case "revenue":
      return p.revenue;
    case "appointments":
      return p.appointments;
    case "avg":
      return p.completed > 0 ? Math.round(p.revenue / p.completed) : 0;
    case "net":
      return p.netIncome ?? 0;
  }
}

/** Короткий підпис значення на осі й біля точки: гривні в тисячах, записи - цілі. */
export const metricShort = (v: number, m: ChartMetric): string => `${v < 0 ? "−" : ""}${m === "appointments" ? Math.abs(v) : m === "avg" ? Math.round(Math.abs(v)) : thousands(Math.abs(v))}`;

/** Повний підпис значення для зчитувачів і підказок. */
export const metricFull = (v: number, m: ChartMetric): string => (m === "appointments" ? String(v) : m === "avg" ? money(v) : moneyExact(v));

export interface ChartGeometry {
  /** Верхня й нижня межі осі Y (включно з 0). */
  max: number;
  min: number;
  /** Координати точок у відсотках viewBox 0..100 (x - центр слота, y - зверху вниз). */
  points: { x: number; y: number }[];
  /** Позиція нульової лінії по Y. */
  zeroY: number;
  line: string;
  area: string;
}

/** Геометрія області-графіка: слоти однакової ширини, x = центр слота; від'ємні значення (чистий дохід) йдуть нижче нуля. */
export function chartGeometry(values: number[]): ChartGeometry {
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = max - min;
  const yOf = (v: number) => 4 + (1 - (v - min) / span) * 92;
  const zeroY = yOf(0);
  const n = values.length;
  const points = values.map((v, i) => ({ x: ((i + 0.5) / n) * 100, y: yOf(v) }));
  const f = (n2: number) => Math.round(n2 * 100) / 100;
  const line = points.map((p, i) => `${i ? "L" : "M"}${f(p.x)} ${f(p.y)}`).join(" ");
  const area = n === 0 ? "" : `${line} L${f(points[n - 1].x)} ${f(zeroY)} L${f(points[0].x)} ${f(zeroY)} Z`;
  return { max, min, points, zeroY, line, area };
}
