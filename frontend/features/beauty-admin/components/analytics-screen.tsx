"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canSeeFinance } from "@/features/beauty-auth/permissions";
import { type ChartMetric } from "../analytics/breakdown";
import { targetOf, type DetailsTarget } from "../analytics/details";
import { downloadCsv, locationCsv, networkCsv, promoPeriod, promoWhere, promotionsCsv } from "../analytics/csv";
import { computeDelta, describeDelta } from "../analytics/delta";
import { heroKpis, locationKpis, percentLabel, promotionKpis } from "../analytics/kpis";
import {
  parseRangeParams,
  previousRange,
  rangeLabel,
  rangeLabelShort,
  referenceZone,
  resolveRange,
  serializeRangeParams,
  type RangeState,
} from "../analytics/ranges";
import { todayInZone } from "../../beauty-shared/zone-time";
import { useT } from "@/lib/i18n";
import { useAnalyticsText } from "../use-i18n-helpers";
import {
  useLocationBreakdown,
  useLocations,
  useLocationsAnalytics,
  useNetworkAnalytics,
  useNetworkBreakdown,
  useNetworkSeries,
  usePromotionAnalytics,
} from "../hooks/use-beauty-admin";
import type { AnalyticsQuery } from "../types";
import { AnalyticsDetailsPanel } from "./analytics-details-panel";
import { AnalyticsKpiGrid, AtelierTable, ComparePill, DeltaText, ExportButton, RangeSwitcher } from "./analytics-parts";
import { CategoryShare } from "./analytics/category-share";
import { FinanceLedger } from "./analytics/finance-ledger";
import { HeroKpiCards } from "./analytics/kpi-cards";
import { RevenueTrend } from "./analytics/revenue-trend";
import { SourceDonut } from "./analytics/source-donut";
import { SpecialistsTable } from "./analytics/specialists-table";
import { OverviewCard } from "./overview/card";
import { BarRow, Card, Chip, PageHeader, ProgressBar, QueryState, RowLink, Switch, TextLink, SecondaryButton } from "./ui";

type Tab = "net" | "loc" | "promo";

const pctOf = (v: number, max: number) => (max > 0 ? Math.round((v / max) * 100) : 0);
const TD = "px-3 py-3";

function Toolbar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-3">{children}</div>;
}

function NetworkTab({ q, zone, onZone }: { q: AnalyticsQuery; zone: string; onZone: (z: string) => void }) {
  const tx = useAnalyticsText();
  const { t, fmt } = tx;
  const net = useNetworkAnalytics(q);
  const series = useNetworkSeries(q);
  const bd = useNetworkBreakdown(q);
  const locs = useLocationsAnalytics(q);
  const tz = net.data?.timezone;
  useEffect(() => {
    // Еталонна зона мережі - з відповіді сервера (§19.1): якщо відрізняється від припущеної, пересчитуємо пресети.
    if (tz && tz !== zone) onZone(tz);
  }, [tz, zone, onZone]);

  const [metric, setMetric] = useState<ChartMetric>("revenue");
  const [open, setOpen] = useState<{ target: DetailsTarget; opener: HTMLElement | null } | null>(null);
  const rows = locs.data ?? [];
  const maxRev = Math.max(0, ...rows.map((l) => l.revenue));
  const totals = net.data?.totals;
  const prev = q.compare ? net.data?.previous : null;
  return (
    <>
      <Toolbar>
        {prev && totals ? <ComparePill cur={totals.revenue} prev={prev.revenue} /> : null}
        <ExportButton
          disabled={!net.data || !series.data}
          onClick={() => net.data && series.data && downloadCsv(networkCsv(net.data, series.data, q.compare, bd.data, tx))}
        />
      </Toolbar>
      <QueryState isPending={net.isPending} isError={net.isError} onRetry={() => net.refetch()}>
        {net.data ? <HeroKpiCards items={heroKpis(net.data, bd.data, q.compare, tx)} /> : null}
        {totals && (totals.withoutCost ?? 0) > 0 ? (
          <div role="status" data-testid="without-cost-banner" className="flex flex-wrap items-center gap-x-3 rounded-xl bg-[#FFF1CC] px-4 py-3 text-sm text-[#5C3900]">
            <span>
              {t("withoutCostBanner", { count: totals.withoutCost ?? 0, sum: fmt.moneyExact(totals.revenueWithoutCost ?? 0) })}
            </span>
            <TextLink href="/beauty/services">{t("setCost")}</TextLink>
          </div>
        ) : null}
      </QueryState>
      {bd.isError && !bd.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-6 text-sm">
          <span>{t("breakdownError")}</span>
          <SecondaryButton onClick={() => bd.refetch()}>{t("retry")}</SecondaryButton>
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <QueryState isPending={series.isPending} isError={series.isError} onRetry={() => series.refetch()}>
            {series.data ? (
              <RevenueTrend
                series={series.data}
                metric={metric}
                onMetric={setMetric}
                rangeNote={rangeLabelShort(q, tx)}
                onOpen={(p, el) => setOpen({ target: targetOf(p, series.data.granularity), opener: el })}
              />
            ) : null}
          </QueryState>
        </div>
        <div className="min-w-0 lg:col-span-4">
          <QueryState isPending={bd.isPending} isError={false}>
            {bd.data ? <CategoryShare breakdown={bd.data} /> : null}
          </QueryState>
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <QueryState isPending={bd.isPending} isError={false}>
            {bd.data ? <SpecialistsTable breakdown={bd.data} /> : null}
          </QueryState>
        </div>
        <div className="min-w-0 lg:col-span-4">
          <QueryState isPending={bd.isPending} isError={false}>
            {bd.data ? <SourceDonut breakdown={bd.data} /> : null}
          </QueryState>
        </div>
      </div>
      {totals && bd.data ? <FinanceLedger totals={totals} breakdown={bd.data} /> : null}
      <OverviewCard className="flex flex-col gap-4">
        <h2 className="t-hl-sm text-(--ink)">{t("net.revenueByLocation")}</h2>
        <QueryState isPending={locs.isPending} isError={locs.isError} onRetry={() => locs.refetch()}>
          {rows.length === 0 ? <p className="t-body-md m-0 text-(--on-surface-variant)">{t("net.noLocations")}</p> : null}
          {rows.map((l) => (
            <div key={l.locationId} className="flex flex-col gap-1">
              <BarRow
                label={l.isActive ? l.name : t("inactiveName", { name: l.name })}
                value={fmt.money(l.revenue)}
                pct={pctOf(l.revenue, maxRev)}
                note={
                  l.netIncome !== undefined
                    ? t("net.locationNoteNet", { appointments: l.appointments, cancelled: l.cancelled, net: fmt.moneyExact(l.netIncome) })
                    : t("net.locationNote", { appointments: l.appointments, cancelled: l.cancelled })
                }
              />
              {q.compare && l.previous ? <DeltaText view={describeDelta(computeDelta(l.revenue, l.previous.revenue), "money", "up-good", tx)} /> : null}
            </div>
          ))}
        </QueryState>
      </OverviewCard>
      {open ? <AnalyticsDetailsPanel key={`${open.target.from}|${open.target.to}`} target={open.target} returnFocus={open.opener} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function LocationsTab({ q }: { q: AnalyticsQuery }) {
  const tx = useAnalyticsText();
  const { t, fmt } = tx;
  const [chosen, setLoc] = useState<string | null>(null);
  const locs = useLocationsAnalytics(q);
  const list = locs.data ?? [];
  // Початковий заклад = перший реальний (не вигаданий id, аудит F6).
  const loc = (chosen !== null && list.some((l) => l.locationId === chosen) ? chosen : list[0]?.locationId) ?? "";
  const stat = list.find((l) => l.locationId === loc) ?? null;
  const b = useLocationBreakdown(loc, q, loc !== "");

  if (locs.isSuccess && list.length === 0) {
    return <p className="text-sm text-(--muted)">{t("loc.empty")}</p>;
  }
  const maxSvc = Math.max(0, ...(b.data?.services.map((s) => s.revenue) ?? [0]));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("location")}>
          {list.map((l) => (
            <Chip key={l.locationId} variant="soft" pressed={loc === l.locationId} onClick={() => setLoc(l.locationId)}>
              {l.isActive ? l.name : t("inactiveName", { name: l.name })}
            </Chip>
          ))}
        </div>
        <ExportButton disabled={!b.data || b.isFetching} onClick={() => b.data && downloadCsv(locationCsv(stat, b.data, tx))} />
      </div>
      <QueryState isPending={locs.isPending || (loc !== "" && b.isPending)} isError={locs.isError || b.isError} onRetry={() => { void locs.refetch(); void b.refetch(); }}>
        {stat && b.data ? (
          <>
            <AnalyticsKpiGrid items={locationKpis(stat, q.compare, tx)} />
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
              <OverviewCard className="flex flex-col gap-4 lg:col-span-8">
                <h2 className="t-hl-sm text-(--ink)">{t("loc.specialists")}</h2>
                <AtelierTable headers={[t("columns.specialist"), t("columns.appointments"), t("columns.revenue"), t("columns.load")]} minWidth={440} caption={t("loc.specialists")}>
                  {b.data.specialists.map((r) => (
                    <tr key={r.specialistId} className="border-t border-(--line) transition-colors hover:bg-(--surface-low)">
                      <td className={`${TD} font-semibold`}>
                        <RowLink href={`/beauty/staff/${r.specialistId}`}>{r.isActive ? r.name : t("inactiveName", { name: r.name })}</RowLink>
                      </td>
                      <td className={TD}>{r.appointments}</td>
                      <td className={TD}>{fmt.money(r.revenue)}</td>
                      <td className={TD}>
                        <span className="flex items-center gap-2">
                          <span className="block w-[90px]">
                            <ProgressBar pct={r.load === null ? 0 : Math.round(r.load * 100)} thin />
                          </span>
                          {percentLabel(r.load, 0, tx)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </AtelierTable>
                {b.data.specialists.length === 0 ? <p className="t-body-md m-0 text-(--on-surface-variant)">{t("loc.noSpecialists")}</p> : null}
              </OverviewCard>
              <OverviewCard className="flex flex-col gap-4 lg:col-span-4">
                <h2 className="t-hl-sm text-(--ink)">{t("loc.topServices")}</h2>
                {b.data.services.slice(0, 5).map((s) => (
                  <BarRow key={s.serviceId} label={s.name} value={fmt.money(s.revenue)} pct={pctOf(s.revenue, maxSvc)} />
                ))}
                {b.data.services.length === 0 ? <p className="t-body-md m-0 text-(--on-surface-variant)">{t("loc.noServices")}</p> : null}
              </OverviewCard>
            </div>
          </>
        ) : null}
      </QueryState>
    </>
  );
}

function PromosTab({ q }: { q: AnalyticsQuery }) {
  const tx = useAnalyticsText();
  const { t, fmt } = tx;
  const a = usePromotionAnalytics(q);
  const rows = a.data?.rows ?? [];
  const maxUses = Math.max(0, ...rows.map((r) => r.uses));
  return (
    <>
      <Toolbar>
        <ExportButton disabled={!a.data} onClick={() => a.data && downloadCsv(promotionsCsv(a.data.rows, q.from, q.to, q.compare, tx))} />
      </Toolbar>
      <QueryState isPending={a.isPending} isError={a.isError} onRetry={() => a.refetch()}>
        {a.data ? (
          <>
            <AnalyticsKpiGrid items={promotionKpis(rows, q.compare, tx)} />
            <OverviewCard className="flex flex-col gap-4">
              <h2 className="t-hl-sm text-(--ink)">{t("promo.effectiveness")}</h2>
              <AtelierTable headers={[t("columns.promotion"), t("columns.period"), t("columns.locations"), t("columns.uses"), t("columns.revenue"), t("columns.discounts")]} minWidth={700} caption={t("promo.effectiveness")}>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-(--line) transition-colors hover:bg-(--surface-low)">
                    <td className={`${TD} font-semibold`}>
                      <RowLink href="/beauty/promos">{r.name}</RowLink>
                    </td>
                    <td className={`${TD} text-(--muted)`}>{promoPeriod(r, tx)}</td>
                    <td className={`${TD} text-(--muted)`}>{promoWhere(r, tx)}</td>
                    <td className={TD}>
                      <div>{r.uses}</div>
                      {q.compare ? <DeltaText view={describeDelta(computeDelta(r.uses, r.previous?.uses), "count", "up-good", tx)} /> : null}
                    </td>
                    <td className={`${TD} font-semibold`}>
                      <div>{fmt.money(r.revenue)}</div>
                      {q.compare ? <DeltaText view={describeDelta(computeDelta(r.revenue, r.previous?.revenue), "money", "up-good", tx)} /> : null}
                    </td>
                    <td className={`${TD} font-semibold text-(--promo)`}>{fmt.money(r.discountTotal)}</td>
                  </tr>
                ))}
              </AtelierTable>
              {rows.length === 0 ? <p className="t-body-md m-0 text-(--on-surface-variant)">{t("promo.empty")}</p> : null}
            </OverviewCard>
            {rows.length > 0 ? (
              <OverviewCard className="flex flex-col gap-4">
                <h2 className="t-hl-sm text-(--ink)">{t("promo.usage")}</h2>
                {rows.map((r) => (
                  <BarRow key={r.id} label={r.name} value={String(r.uses)} pct={pctOf(r.uses, maxUses)} color="bg-(--promo)" />
                ))}
              </OverviewCard>
            ) : null}
          </>
        ) : null}
      </QueryState>
    </>
  );
}

/** Стан діапазону живе в URL (`?range=&from=&to=&compare=1`); оновлюється через History API (Next синхронізує `useSearchParams`). */
function writeUrl(state: RangeState) {
  const qs = serializeRangeParams(state);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
}

export function AnalyticsScreen() {
  const { user } = useAuth();
  const t = useT("analytics");
  // Фінансові поля й деталі періоду - лише owner/admin (§24.9); specialist отримує 403 від API, тож розділ йому не показується.
  if (!canSeeFinance(user)) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Card>
          <p role="note" className="text-sm">
            {t("onlyManagers")}
          </p>
        </Card>
      </>
    );
  }
  return <AnalyticsView />;
}

const TAB_PILL = "t-label-md flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border-0 px-4 py-2 shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors";

function AnalyticsView() {
  const tx = useAnalyticsText();
  const { t } = tx;
  const sp = useSearchParams();
  const [tab, setTab] = useState<Tab>("net");
  const [state, setState] = useState<RangeState>(() => parseRangeParams(sp ?? new URLSearchParams()));
  const locations = useLocations();
  const [zoneFromServer, setZoneFromServer] = useState<string | null>(null);

  const zone = zoneFromServer ?? referenceZone(locations.data ?? []);
  const ready = !locations.isPending || zoneFromServer !== null;
  const range = resolveRange(state, todayInZone(zone));
  const invalidCustom = state.preset === "custom" && range === null;

  const update = (next: RangeState) => {
    setState(next);
    writeUrl(next);
  };

  const q: AnalyticsQuery | null = range ? { ...range, compare: state.compare } : null;
  const prev = range && state.compare ? previousRange(range) : null;
  const tabs: { id: Tab; label: string }[] = [
    { id: "net", label: t("tabs.net") },
    { id: "loc", label: t("tabs.loc") },
    { id: "promo", label: t("tabs.promo") },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div className="flex flex-col gap-1">
          <div className="t-label-sm flex items-center gap-2 tracking-widest text-(--outline) uppercase">
            <span>{t("workspace")}</span>
            <span aria-hidden="true" className="inline-block size-1 rounded-full bg-(--outline-variant)" />
            <span className="text-(--accent)">{t("section")}</span>
          </div>
          <h1 className="t-hl-lg tracking-tight text-(--ink)">{t("heading")}</h1>
          <div className="t-body-md text-(--on-surface-variant)">
            {range ? (
              <>
                <span>{rangeLabel(range, tx)}</span>
                {prev ? <span className="block">{t("compareWith", { range: rangeLabelShort(prev, tx) })}</span> : null}
              </>
            ) : (
              t("pickPeriod")
            )}
          </div>
        </div>
        <div className="flex flex-col gap-3 lg:items-end">
          <RangeSwitcher state={state} resolved={range} onChange={update} />
          <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-1 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
            <Switch label={t("compareSwitch")} checked={state.compare} onChange={(compare) => update({ ...state, compare })} />
            <span className="t-label-lg" aria-hidden="true">
              {t("compareSwitch")}
            </span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("tabsLabel")}>
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`${TAB_PILL} ${tab === x.id ? "bg-(--primary-container) text-(--on-primary-container)" : "bg-white text-(--ink) hover:bg-(--surface-container-high)"}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      {!ready ? (
        <QueryState isPending isError={false}>
          {null}
        </QueryState>
      ) : invalidCustom || !q ? (
        <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
          {t("invalidPeriod")}
        </p>
      ) : (
        <>
          {tab === "net" ? <NetworkTab q={q} zone={zone} onZone={setZoneFromServer} /> : null}
          {tab === "loc" ? <LocationsTab q={q} /> : null}
          {tab === "promo" ? <PromosTab q={q} /> : null}
        </>
      )}
    </div>
  );
}
