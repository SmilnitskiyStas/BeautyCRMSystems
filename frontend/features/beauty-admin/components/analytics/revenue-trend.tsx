"use client";

import { useId, useState } from "react";
import { chartGeometry, hasNetIncome, metricFull, metricShort, metricValue, type ChartMetric } from "../../analytics/breakdown";
import { pointFullLabel, pointLabel } from "../../analytics/series";
import { currencySymbol } from "../../service-costs";
import type { AnalyticsText } from "../../analytics/text";
import { useAnalyticsText } from "../../use-i18n-helpers";
import type { NetworkSeries, SeriesPoint } from "../../types";
import { OverviewCard } from "../overview/card";

const POINT_MIN_WIDTH: Record<NetworkSeries["granularity"], number> = { day: 36, week: 70, month: 76 };
const unitOf = (m: ChartMetric, { t, fmt }: AnalyticsText): string => {
  if (m === "appointments") return t("chart.unitAppointments");
  const currency = currencySymbol(fmt);
  return m === "avg" ? currency : t("chart.unitThousands", { currency });
};
const TICKS = [0, 1 / 3, 2 / 3, 1];

/** Метрики-пілюлі: `radiogroup` без впливу на режим порівняння. «Чистий дохід» лише коли backend віддав фінанси. */
function MetricPills({ value, onChange, withNet }: { value: ChartMetric; onChange: (m: ChartMetric) => void; withNet: boolean }) {
  const { t } = useAnalyticsText();
  const ids: ChartMetric[] = withNet ? ["revenue", "appointments", "avg", "net"] : ["revenue", "appointments", "avg"];
  return (
    <div role="radiogroup" aria-label={t("chart.metricLabel")} className="flex flex-wrap gap-1 rounded-xl bg-(--surface-container) p-1">
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={`t-label-lg min-h-11 cursor-pointer rounded-lg border-0 px-3 transition-colors ${value === id ? "bg-white text-(--ink) shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "bg-transparent text-(--on-surface-variant) hover:bg-(--surface-container-high)"}`}
        >
          {t(`metric.${id}`)}
        </button>
      ))}
    </div>
  );
}

function pointAria(p: SeriesPoint, g: NetworkSeries["granularity"], m: ChartMetric, tx: AnalyticsText): string {
  const { t, fmt } = tx;
  const parts = [t("chart.point", { period: pointFullLabel(p, g, tx), revenue: fmt.moneyExact(p.revenue) })];
  if (p.netIncome !== undefined) parts.push(t("chart.pointNet", { value: fmt.moneyExact(p.netIncome) }));
  if (m === "appointments") parts.push(t("chart.pointCount", { count: p.appointments }));
  if (m === "avg") parts.push(t("chart.pointAvg", { value: metricFull(metricValue(p, "avg"), "avg", tx) }));
  return t("chart.pointOpen", { text: parts.join(", ") });
}

/**
 * Область-графік динаміки (SVG без залежностей). Кожен слот - `<button>` на всю висоту (Enter/Space нативно, видимий фокус,
 * `aria-label` з числами); SVG має `role="img"` і підсумок. Анімація лише за `motion-safe`.
 */
export function RevenueTrend({
  series,
  metric,
  onMetric,
  onOpen,
  rangeNote,
}: {
  series: NetworkSeries;
  metric: ChartMetric;
  onMetric: (m: ChartMetric) => void;
  onOpen: (p: SeriesPoint, button: HTMLButtonElement) => void;
  rangeNote: string;
}) {
  const tx = useAnalyticsText();
  const { t } = tx;
  const gradId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const { points, granularity } = series;
  const withNet = hasNetIncome(series);
  const m: ChartMetric = metric === "net" && !withNet ? "revenue" : metric;
  const values = points.map((p) => metricValue(p, m));
  const g = chartGeometry(values);
  const n = points.length;
  const span = g.max - g.min;
  const yOf = (f: number) => 4 + (1 - f) * 92;
  const metricName = t(`metric.${m}`);
  const by = t(`granularity.${granularity}`);
  const summary = n
    ? t("chart.summary", { metric: metricName, by, count: n, from: pointFullLabel(points[0], granularity, tx), to: pointFullLabel(points[n - 1], granularity, tx), max: metricFull(Math.max(...values), m, tx) })
    : t("chart.noData");

  return (
    <OverviewCard className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="t-hl-sm text-(--ink)">
            {t(`chart.title.${m}`, { by })}
          </h2>
          <p className="t-body-sm mt-1 text-(--outline)">
            {t("chart.hint", { range: rangeNote, unit: unitOf(m, tx) })}
          </p>
        </div>
        <MetricPills value={m} onChange={onMetric} withNet={withNet} />
      </div>
      <div className="t-label-md flex items-center gap-2 text-(--on-surface-variant)">
        <span aria-hidden="true" className="inline-block h-0.5 w-5 rounded-full bg-(--accent)" />
        {metricName}
      </div>
      {n === 0 ? (
        <p className="t-body-md m-0 text-(--on-surface-variant)">{t("chart.empty")}</p>
      ) : (
        <div role="region" aria-label={t("chart.region")} className="overflow-x-auto">
          <div className="relative h-[280px]" style={{ minWidth: 56 + n * (POINT_MIN_WIDTH[granularity] + 4) }}>
            {TICKS.map((f) => (
              <span key={f} aria-hidden="true" className="t-label-sm absolute left-0 w-11 -translate-y-1/2 pr-2 text-right text-(--outline)" style={{ top: `calc(8px + (100% - 40px) * ${yOf(f) / 100})`, display: "block" }}>
                {metricShort(g.min + span * f, m, tx)}
              </span>
            ))}
            <div className="absolute top-2 right-0 bottom-8 left-11">
              <svg role="img" aria-label={summary} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {TICKS.map((f) => (
                  <line key={f} x1="0" x2="100" y1={yOf(f)} y2={yOf(f)} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                ))}
                {g.min < 0 ? <line x1="0" x2="100" y1={g.zeroY} y2={g.zeroY} stroke="var(--outline-variant)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" /> : null}
                <path d={g.area} fill={`url(#${gradId})`} />
                <path d={g.line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </svg>
              <ul className="absolute inset-0 m-0 flex list-none p-0" aria-label={t("chart.byPeriods", { metric: metricName })}>
                {points.map((p, i) => {
                  const pt = g.points[i];
                  const neg = values[i] < 0;
                  const active = hover === i;
                  const label = pointAria(p, granularity, m, tx);
                  return (
                    <li key={p.from} className="h-full min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={label}
                        data-point={p.from}
                        onClick={(e) => onOpen(p, e.currentTarget)}
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={() => setHover(i)}
                        onBlur={() => setHover(null)}
                        className="group relative block h-full w-full cursor-pointer border-0 bg-transparent p-0 hover:bg-(--surface-container)/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--accent)"
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute left-1/2 block -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white motion-safe:transition-transform ${active ? "scale-125" : ""} ${neg ? "border-[#C0392B]" : "border-(--accent)"} ${i === n - 1 || active ? "size-3.5" : "size-2.5"}`}
                          style={{ top: `${pt.y}%` }}
                        />
                        {active ? (
                          <span
                            aria-hidden="true"
                            className={`t-label-md pointer-events-none absolute z-10 rounded-lg bg-(--ink) px-2 py-1 whitespace-nowrap text-white shadow-md ${pt.y < 28 ? "" : "-translate-y-full"} ${i === 0 ? "left-0" : i === n - 1 ? "right-0" : "left-1/2 -translate-x-1/2"}`}
                            /* Біля верхнього краю підказка йде під точку, інакше її обрізає контейнер з прокруткою. */
                            style={{ top: pt.y < 28 ? `calc(${pt.y}% + 12px)` : `calc(${pt.y}% - 10px)` }}
                          >
                            {pointLabel(p, granularity, tx)} · {metricFull(values[i], m, tx)}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div aria-hidden="true" className="absolute right-0 bottom-0 left-11 flex h-6">
              {points.map((p) => (
                <span key={p.from} className="t-label-sm min-w-0 flex-1 text-center whitespace-nowrap text-(--outline)">
                  {pointLabel(p, granularity, tx)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </OverviewCard>
  );
}
