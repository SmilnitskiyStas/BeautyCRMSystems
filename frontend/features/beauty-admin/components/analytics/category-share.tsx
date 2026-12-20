"use client";

import { categoryRows, pctText } from "../../analytics/breakdown";
import { useAnalyticsText } from "../../use-i18n-helpers";
import { useServiceCategories } from "../../hooks/use-beauty-admin";
import type { NetworkBreakdown } from "../../types";
import { categoryColorWith, savedColorMap } from "../overview/category-color";
import { OverviewCard } from "../overview/card";

/** «За категоріями послуг»: смуги з кольоровою крапкою, сумою й часткою. Колір: збережений вибір має пріоритет, `null` - нейтральний. */
export function CategoryShare({ breakdown }: { breakdown: NetworkBreakdown }) {
  const saved = savedColorMap(useServiceCategories().data);
  const tx = useAnalyticsText();
  const { t, fmt } = tx;
  const rows = categoryRows(breakdown, tx);
  return (
    <OverviewCard className="flex h-full flex-col gap-5">
      <div>
        <h2 className="t-hl-sm text-(--ink)">{t("category.title")}</h2>
        <p className="t-body-sm mt-1 text-(--outline)">{t("category.subtitle")}</p>
      </div>
      {rows.length === 0 ? (
        <p className="t-body-md m-0 text-(--on-surface-variant)">{t("loc.noServices")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-4 p-0" aria-label={t("category.list")}>
          {rows.map((r) => {
            const color = categoryColorWith(r.category, saved);
            return (
              <li key={r.category ?? "__none"} className="flex flex-col gap-1.5" data-category={r.label}>
                <div className="flex items-center justify-between gap-3">
                  <span className="t-label-lg flex min-w-0 items-center gap-2 text-(--ink)">
                    <span aria-hidden="true" className={`size-2.5 flex-none rounded-full ${color}`} />
                    <span className="truncate">{r.label}</span>
                  </span>
                  <span className="t-label-lg flex-none text-(--ink)">
                    {fmt.money(r.revenue)} <span className="text-(--outline)">· {pctText(r.share)}</span>
                  </span>
                </div>
                <div role="img" aria-label={t("category.bar", { label: r.label, share: pctText(r.share), count: r.completed })} className="h-2 overflow-hidden rounded-full bg-(--surface-container-high)">
                  <div className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${color}`} style={{ width: `${Math.max(r.share > 0 ? 2 : 0, Math.round(r.share * 100))}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
