import type { LocationMetrics, LocationStat, NetworkAnalytics, NetworkBreakdown, PromotionStat } from "../types";
import { computeDelta, computeShareDelta, describeDelta, type DeltaKind, type DeltaValue, type DeltaView, type Polarity } from "./delta";
import { UK_ANALYTICS, type AnalyticsText } from "./text";

export interface AnalyticsKpi {
  label: string;
  value: string;
  note?: string;
  /** `undefined` - порівняння вимкнено; `DeltaView` (також «—») - увімкнено. */
  delta?: DeltaView;
}

/** Частка 0..1 -> «12,5%»; `null` -> «—». */
export const percentLabel = (share: number | null | undefined, digits = 0, { fmt }: AnalyticsText = UK_ANALYTICS): string =>
  share == null ? "—" : `${fmt.number(Math.round(share * 100 * 10 ** digits) / 10 ** digits, { maximumFractionDigits: digits })}%`;

type Prev<T> = T | null | undefined;
/** Дельти мовою `tx`; без порівняння - `undefined`. */
function deltas(on: boolean, tx: AnalyticsText) {
  const view = (d: DeltaValue | null, kind: DeltaKind, polarity: Polarity) => (on ? describeDelta(d, kind, polarity, tx) : undefined);
  const diffShare = (cur: number | null, prev: Prev<number | null>, polarity: Polarity) => view(computeShareDelta(cur, prev ?? null), "share", polarity);
  return {
    diff: (cur: number, prev: Prev<number>, kind: DeltaKind, polarity: Polarity = "up-good") => view(computeDelta(cur, prev ?? null), kind, polarity),
    diffShare,
    /** Маржа в п.п. між періодами: `marginPercent` - відсотки (42,5), а `computeShareDelta` чекає частку. */
    marginDelta: (cur: number | null | undefined, prev: Prev<number | null>) =>
      diffShare(cur == null ? null : cur / 100, prev == null ? null : prev / 100, "up-good"),
  };
}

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
export function heroKpis(net: NetworkAnalytics, bd: NetworkBreakdown | undefined, on: boolean, tx: AnalyticsText = UK_ANALYTICS): HeroKpi[] {
  const { t: tr, fmt } = tx;
  const { diff } = deltas(on, tx);
  const nf = (n: number) => fmt.number(n);
  const t = net.totals;
  const p = on ? net.previous : null;
  const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  const hasNet = t.netIncome !== undefined;
  const revenue: HeroKpi = hasNet
    ? {
        id: "revenue",
        label: tr("kpi.netIncome"),
        value: fmt.moneyExact(t.netIncome ?? 0),
        delta: diff(t.netIncome ?? 0, p?.netIncome, "money"),
        note: tr("kpi.revenueNote", { revenue: fmt.money(t.revenue), margin: fmt.percent(t.marginPercent) }),
        bar: t.marginPercent == null ? null : { pct: Math.max(0, Math.min(100, Math.round(t.marginPercent))), label: tr("kpi.marginBar") },
      }
    : { id: "revenue", label: tr("kpi.revenue"), value: fmt.money(t.revenue), delta: diff(t.revenue, p?.revenue, "money"), note: tr("kpi.completedNote", { count: t.completed }), bar: null };
  const clientsTotal = bd ? bd.newClients + bd.returningClients : 0;
  const clients: HeroKpi = bd
    ? {
        id: "clients",
        label: tr("kpi.clients"),
        value: nf(clientsTotal),
        delta: diff(clientsTotal, bd.previous ? bd.previous.newClients + bd.previous.returningClients : null, "count"),
        note: tr("kpi.clientsNote", { fresh: nf(bd.newClients), returning: nf(bd.returningClients) }),
        bar: clientsTotal > 0 ? { pct: pct(bd.newClients, clientsTotal), label: tr("kpi.newBar") } : null,
      }
    : { id: "clients", label: tr("kpi.newClients"), value: nf(t.newClients), delta: diff(t.newClients, p?.newClients, "count"), note: tr("kpi.forPeriod"), bar: null };
  return [
    revenue,
    { id: "check", label: tr("kpi.averageCheck"), value: fmt.money(Math.round(t.averageCheck)), delta: diff(t.averageCheck, p?.averageCheck, "money"), note: tr("kpi.averageNote", { count: nf(t.completed) }), bar: null },
    {
      id: "completed",
      label: tr("kpi.completed"),
      value: nf(t.completed),
      delta: diff(t.completed, p?.completed, "count"),
      note: tr("kpi.completedBreakdown", { total: nf(t.appointments), cancelled: nf(t.cancelled), noShow: nf(t.noShow) }),
      bar: t.appointments > 0 ? { pct: pct(t.completed, t.appointments), label: tr("kpi.completedBar") } : null,
    },
    clients,
  ];
}

export function locationKpis(s: LocationStat, compare: boolean, tx: AnalyticsText = UK_ANALYTICS): AnalyticsKpi[] {
  const { t, fmt, duration } = tx;
  const { diff, diffShare, marginDelta } = deltas(compare, tx);
  const nf = (n: number) => fmt.number(n);
  const p: LocationMetrics | null = compare ? s.previous : null;
  return [
    { label: t("kpi.locationRevenue"), value: fmt.money(s.revenue), note: t("kpi.completedNote", { count: s.completed }), delta: diff(s.revenue, p?.revenue, "money") },
    ...(s.netIncome === undefined
      ? []
      : [
          { label: t("kpi.netIncome"), value: fmt.moneyExact(s.netIncome), note: t("kpi.marginNote", { value: fmt.percent(s.marginPercent) }), delta: diff(s.netIncome, p?.netIncome, "money") },
          { label: t("kpi.margin"), value: fmt.percent(s.marginPercent), delta: marginDelta(s.marginPercent, p?.marginPercent) },
        ]),
    { label: t("kpi.appointments"), value: nf(s.appointments), delta: diff(s.appointments, p?.appointments, "count") },
    { label: t("kpi.cancelled"), value: nf(s.cancelled), delta: diff(s.cancelled, p?.cancelled, "count", "down-good") },
    { label: t("kpi.noShow"), value: nf(s.noShow), delta: diff(s.noShow, p?.noShow, "count", "down-good") },
    {
      label: t("kpi.load"),
      value: percentLabel(s.load, 0, tx),
      note: s.availableMinutes > 0 ? t("kpi.loadNote", { busy: duration(s.busyMinutes) || t("kpi.zeroMinutes"), available: duration(s.availableMinutes) }) : t("kpi.noHours"),
      delta: diffShare(s.load, p?.load, "up-good"),
    },
  ];
}

export function promotionKpis(rows: PromotionStat[], compare: boolean, tx: AnalyticsText = UK_ANALYTICS): AnalyticsKpi[] {
  const { t, fmt } = tx;
  const { diff } = deltas(compare, tx);
  const nf = (n: number) => fmt.number(n);
  const sum = (pick: (r: PromotionStat) => number) => rows.reduce((a, r) => a + pick(r), 0);
  const prev = (pick: (r: { uses: number; revenue: number; discountTotal: number }) => number) =>
    compare ? rows.reduce((a, r) => a + (r.previous ? pick(r.previous) : 0), 0) : null;
  return [
    { label: t("kpi.promoUses"), value: nf(sum((r) => r.uses)), delta: diff(sum((r) => r.uses), prev((r) => r.uses), "count") },
    { label: t("kpi.promoRevenue"), value: fmt.money(sum((r) => r.revenue)), delta: diff(sum((r) => r.revenue), prev((r) => r.revenue), "money") },
    { label: t("kpi.discounts"), value: fmt.money(sum((r) => r.discountTotal)), note: t("kpi.discountsNote"), delta: diff(sum((r) => r.discountTotal), prev((r) => r.discountTotal), "money", "neutral") },
  ];
}
