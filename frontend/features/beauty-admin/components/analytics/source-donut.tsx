"use client";

import { donutSegments, pctText, SOURCE_COLOR, sourceRows } from "../../analytics/breakdown";
import { useT } from "@/lib/i18n";
import type { NetworkBreakdown } from "../../types";
import { OverviewCard } from "../overview/card";

/** «Джерела записів»: SVG-донат (`role="img"` з числами в підписі), список джерел і підсумок нових/постійних клієнтів. */
export function SourceDonut({ breakdown }: { breakdown: NetworkBreakdown }) {
  const t = useT("analytics");
  const rows = sourceRows(breakdown);
  const total = rows.reduce((a, r) => a + r.appointments, 0);
  const segs = donutSegments(rows);
  const R = 15.9155; // довжина кола = 100
  const label = t("sources.aria", { total, list: rows.map((r) => `${t(`source.${r.source}`)} ${pctText(r.share)} (${r.appointments})`).join(", ") });
  return (
    <OverviewCard className="flex h-full flex-col gap-5">
      <div>
        <h2 className="t-hl-sm text-(--ink)">{t("sources.title")}</h2>
        <p className="t-body-sm mt-1 text-(--outline)">{t("sources.subtitle")}</p>
      </div>
      {total === 0 ? (
        <p className="t-body-md m-0 text-(--on-surface-variant)">{t("sources.empty")}</p>
      ) : (
        <>
          <div className="relative mx-auto size-40">
            <svg role="img" aria-label={label} viewBox="0 0 40 40" className="size-full -rotate-90">
              <circle cx="20" cy="20" r={R} fill="none" stroke="var(--surface-container-high)" strokeWidth="5" />
              {rows.map((r, i) => (
                <circle
                  key={r.source}
                  cx="20"
                  cy="20"
                  r={R}
                  fill="none"
                  stroke={SOURCE_COLOR[r.source]}
                  strokeWidth="5"
                  strokeDasharray={`${Math.max(0, segs[i].dash - (rows.length > 1 ? 0.6 : 0))} ${100 - segs[i].dash + (rows.length > 1 ? 0.6 : 0)}`}
                  strokeDashoffset={segs[i].offset}
                />
              ))}
            </svg>
            <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="t-hl-sm text-(--ink)">{total}</span>
              <span className="t-label-sm text-(--outline)">{t("sources.center")}</span>
            </div>
          </div>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0" aria-label={t("sources.title")}>
            {rows.map((r) => (
              <li key={r.source} className="flex items-center justify-between gap-3">
                <span className="t-label-lg flex items-center gap-2 text-(--ink)">
                  <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: SOURCE_COLOR[r.source] }} />
                  {t(`source.${r.source}`)}
                </span>
                <span className="t-label-lg text-(--ink)">
                  {pctText(r.share)} <span className="text-(--outline)">· {r.appointments}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="t-body-md m-0 border-t border-(--line) pt-4 text-(--on-surface-variant)" data-testid="client-split">
        {t.rich("sources.split", {
          b: (chunks) => <span className="font-semibold text-(--ink)">{chunks}</span>,
          fresh: breakdown.newClients,
          returning: breakdown.returningClients,
        })}
      </p>
    </OverviewCard>
  );
}
