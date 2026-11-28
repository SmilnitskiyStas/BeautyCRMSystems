import { durationLabel, money, moneyExact, percentValue } from "../format";
import type { LocationMetrics, LocationStat, NetworkAnalytics, NetworkBreakdown, PromotionStat } from "../types";
import { computeDelta, computeShareDelta, describeDelta, type DeltaKind, type DeltaValue, type DeltaView, type Polarity } from "./delta";

export interface AnalyticsKpi {
  label: string;
  value: string;
  note?: string;
  /** `undefined` - порівняння вимкнено; `DeltaView` (також «—») - увімкнено. */
  delta?: DeltaView;
}

const NBSP = / | /g;
const nf = (n: number) => n.toLocaleString("uk-UA").replace(NBSP, " ");

/** Частка 0..1 -> «12,5%»; `null` -> «—». */
export const percentLabel = (share: number | null | undefined, digits = 0): string =>
  share == null ? "—" : `${(Math.round(share * 100 * 10 ** digits) / 10 ** digits).toLocaleString("uk-UA", { maximumFractionDigits: digits })}%`;

function withDelta(
  on: boolean,
  d: DeltaValue | null,
  kind: DeltaKind,
  polarity: Polarity,
): DeltaView | undefined {
  return on ? describeDelta(d, kind, polarity) : undefined;
}

type Prev<T> = T | null | undefined;
const diff = (cur: number, prev: Prev<number>, on: boolean, kind: DeltaKind, polarity: Polarity = "up-good") =>
  withDelta(on, computeDelta(cur, prev ?? null), kind, polarity);
const diffShare = (cur: number | null, prev: Prev<number | null>, on: boolean, polarity: Polarity) =>
  withDelta(on, computeShareDelta(cur, prev ?? null), "share", polarity);

/** Маржа в п.п. між періодами: `marginPercent` - відсотки (42,5), а `computeShareDelta` чекає частку. */
const marginDelta = (cur: number | null | undefined, prev: Prev<number | null>, on: boolean) =>
  diffShare(cur == null ? null : cur / 100, prev == null ? null : prev / 100, on, "up-good");

/** KPI-картка шапки екрана «Аналітика»: число, дельта, підпис і тонка смужка (частка 0..100). */
export interface HeroKpi {
  id: "revenue" | "check" | "completed" | "clients";
  label: string;
  value: string;
  delta?: DeltaView;
  note: string;
  bar: { pct: number; label: string } | null;
}

/** Чотири головні KPI: чиста виручка (чистий дохід, якщо є фінанси), середній чек, завершені записи, клієнти (нові/повторні). */
export function heroKpis(net: NetworkAnalytics, bd: NetworkBreakdown | undefined, on: boolean): HeroKpi[] {
  const t = net.totals;
  const p = on ? net.previous : null;
  const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  const hasNet = t.netIncome !== undefined;
  const revenue: HeroKpi = hasNet
    ? {
        id: "revenue",
        label: "Чистий дохід",
        value: moneyExact(t.netIncome ?? 0),
        delta: diff(t.netIncome ?? 0, p?.netIncome, on, "money"),
        note: `виручка ${money(t.revenue)} · маржа ${percentValue(t.marginPercent)}`,
        bar: t.marginPercent == null ? null : { pct: Math.max(0, Math.min(100, Math.round(t.marginPercent))), label: "маржа" },
      }
    : { id: "revenue", label: "Виручка", value: money(t.revenue), delta: diff(t.revenue, p?.revenue, on, "money"), note: `завершено: ${t.completed}`, bar: null };
  const clientsTotal = bd ? bd.newClients + bd.returningClients : 0;
  const clients: HeroKpi = bd
    ? {
        id: "clients",
        label: "Клієнти",
        value: nf(clientsTotal),
        delta: diff(clientsTotal, bd.previous ? bd.previous.newClients + bd.previous.returningClients : null, on, "count"),
        note: `нових ${nf(bd.newClients)} · постійних ${nf(bd.returningClients)}`,
        bar: clientsTotal > 0 ? { pct: pct(bd.newClients, clientsTotal), label: "нові" } : null,
      }
    : { id: "clients", label: "Нові клієнти", value: nf(t.newClients), delta: diff(t.newClients, p?.newClients, on, "count"), note: "за період", bar: null };
  return [
    revenue,
    { id: "check", label: "Середній чек", value: money(Math.round(t.averageCheck)), delta: diff(t.averageCheck, p?.averageCheck, on, "money"), note: `по ${nf(t.completed)} завершених`, bar: null },
    {
      id: "completed",
      label: "Завершені записи",
      value: nf(t.completed),
      delta: diff(t.completed, p?.completed, on, "count"),
      note: `з ${nf(t.appointments)} · скасовано ${nf(t.cancelled)} · не прийшли ${nf(t.noShow)}`,
      bar: t.appointments > 0 ? { pct: pct(t.completed, t.appointments), label: "завершені" } : null,
    },
    clients,
  ];
}

export function locationKpis(s: LocationStat, compare: boolean): AnalyticsKpi[] {
  const p: LocationMetrics | null = compare ? s.previous : null;
  const on = compare;
  return [
    { label: "Виручка закладу", value: money(s.revenue), note: `завершено: ${s.completed}`, delta: diff(s.revenue, p?.revenue, on, "money") },
    ...(s.netIncome === undefined
      ? []
      : [
          { label: "Чистий дохід", value: moneyExact(s.netIncome), note: `маржа ${percentValue(s.marginPercent)}`, delta: diff(s.netIncome, p?.netIncome, on, "money") },
          { label: "Маржа", value: percentValue(s.marginPercent), delta: marginDelta(s.marginPercent, p?.marginPercent, on) },
        ]),
    { label: "Записів", value: nf(s.appointments), delta: diff(s.appointments, p?.appointments, on, "count") },
    { label: "Скасовано", value: nf(s.cancelled), delta: diff(s.cancelled, p?.cancelled, on, "count", "down-good") },
    { label: "Не прийшли", value: nf(s.noShow), delta: diff(s.noShow, p?.noShow, on, "count", "down-good") },
    {
      label: "Завантаження",
      value: percentLabel(s.load, 0),
      note: s.availableMinutes > 0 ? `зайнято ${durationLabel(s.busyMinutes) || "0 хв"} з ${durationLabel(s.availableMinutes)}` : "немає доступних годин у графіках",
      delta: diffShare(s.load, p?.load, on, "up-good"),
    },
  ];
}

export function promotionKpis(rows: PromotionStat[], compare: boolean): AnalyticsKpi[] {
  const sum = (pick: (r: PromotionStat) => number) => rows.reduce((a, r) => a + pick(r), 0);
  const prev = (pick: (r: { uses: number; revenue: number; discountTotal: number }) => number) =>
    compare ? rows.reduce((a, r) => a + (r.previous ? pick(r.previous) : 0), 0) : null;
  return [
    { label: "Використань акцій", value: nf(sum((r) => r.uses)), delta: diff(sum((r) => r.uses), prev((r) => r.uses), compare, "count") },
    { label: "Виручка по акціях", value: money(sum((r) => r.revenue)), delta: diff(sum((r) => r.revenue), prev((r) => r.revenue), compare, "money") },
    { label: "Віддано знижками", value: money(sum((r) => r.discountTotal)), note: "вартість знижок", delta: diff(sum((r) => r.discountTotal), prev((r) => r.discountTotal), compare, "money", "neutral") },
  ];
}
