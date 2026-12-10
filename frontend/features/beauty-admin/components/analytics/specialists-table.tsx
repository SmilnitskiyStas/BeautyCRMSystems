"use client";

import Link from "next/link";
import { useState } from "react";
import { pctText } from "../../analytics/breakdown";
import { percentLabel } from "../../analytics/kpis";
import { initials } from "../../format";
import { useAnalyticsText } from "../../use-i18n-helpers";
import { useServiceCategories } from "../../hooks/use-beauty-admin";
import type { NetworkBreakdown } from "../../types";
import { categoryColorWith, savedColorMap } from "../overview/category-color";
import { OverviewCard } from "../overview/card";

const LIMIT = 8;
const TH = "t-label-sm px-3 py-3 font-semibold tracking-wider text-(--outline) uppercase";

/** «Продуктивність спеціалістів»: сортування за виручкою, топ-категорія пілюлею, % повторних і завантаження. */
export function SpecialistsTable({ breakdown }: { breakdown: NetworkBreakdown }) {
  const saved = savedColorMap(useServiceCategories().data);
  const [all, setAll] = useState(false);
  const tx = useAnalyticsText();
  const { t, fmt } = tx;
  const byName = fmt.collator();
  const sorted = [...breakdown.specialists].sort((a, b) => b.revenue - a.revenue || byName.compare(a.name, b.name));
  const shown = all ? sorted : sorted.slice(0, LIMIT);
  return (
    <OverviewCard className="flex h-full flex-col gap-4 !p-0">
      <div className="px-6 pt-6">
        <h2 className="t-hl-sm text-(--ink)">{t("team.title")}</h2>
        <p className="t-body-sm mt-1 text-(--outline)">{t("team.subtitle")}</p>
      </div>
      {sorted.length === 0 ? (
        <p className="t-body-md m-0 px-6 pb-6 text-(--on-surface-variant)">{t("loc.noSpecialists")}</p>
      ) : (
        <>
          <div className="overflow-x-auto" role="region" aria-label={t("team.region")} tabIndex={0}>
            <table className="w-full border-collapse text-left" style={{ minWidth: 640 }}>
              <caption className="sr-only">{t("team.caption")}</caption>
              <thead>
                <tr className="bg-(--surface-low)">
                  <th scope="col" className={TH}>{t("columns.specialist")}</th>
                  <th scope="col" className={TH}>{t("team.topCategory")}</th>
                  <th scope="col" className={TH}>{t("team.appointments")}</th>
                  <th scope="col" className={TH}>{t("columns.load")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("columns.revenue")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const loadPct = s.load === null ? 0 : Math.round(s.load * 100);
                  return (
                    <tr key={s.specialistId} className="border-t border-(--line) transition-colors hover:bg-(--surface-low)">
                      <td className="px-3 py-3">
                        <Link href={`/beauty/staff/${s.specialistId}`} className="flex min-h-11 items-center gap-3 text-(--ink) no-underline">
                          <span aria-hidden="true" className="t-label-md flex size-9 flex-none items-center justify-center rounded-full bg-(--tint) text-(--accent)">
                            {initials(s.name)}
                          </span>
                          <span className="t-label-lg">{s.isActive ? s.name : t("inactiveName", { name: s.name })}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        {s.topCategory ? (
                          <span className="t-label-md inline-flex items-center gap-1.5 rounded-full bg-(--surface-container) px-2.5 py-1 text-(--on-surface-variant)">
                            <span aria-hidden="true" className={`size-2 rounded-full ${categoryColorWith(s.topCategory, saved)}`} />
                            {s.topCategory}
                          </span>
                        ) : (
                          <span className="t-body-md text-(--outline)">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="t-label-lg text-(--ink)">{s.appointments}</div>
                        {s.rebookRate !== null ? <div className="t-body-sm text-(--outline)">{t("team.rebook", { share: pctText(s.rebookRate) })}</div> : null}
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-2">
                          <span role="img" aria-label={t("team.loadAria", { value: percentLabel(s.load, 0, tx) })} className="block h-1.5 w-20 overflow-hidden rounded-full bg-(--surface-container-high)">
                            <span className="block h-full rounded-full bg-(--accent)" style={{ width: `${loadPct}%` }} />
                          </span>
                          <span className="t-label-md text-(--on-surface-variant)">{percentLabel(s.load, 0, tx)}</span>
                        </span>
                      </td>
                      <td className="t-label-lg px-3 py-3 text-right text-(--ink)">{fmt.money(s.revenue)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="t-body-sm flex flex-wrap items-center justify-between gap-2 border-t border-(--line) px-6 py-3 text-(--outline)">
            <span>
              {t("team.shown", { shown: shown.length, total: sorted.length })}
            </span>
            {sorted.length > LIMIT ? (
              <button type="button" onClick={() => setAll((v) => !v)} className="t-label-lg min-h-11 cursor-pointer border-0 bg-transparent px-2 text-(--accent) underline underline-offset-4">
                {t(all ? "team.collapse" : "team.showAll")}
              </button>
            ) : null}
          </div>
        </>
      )}
    </OverviewCard>
  );
}
