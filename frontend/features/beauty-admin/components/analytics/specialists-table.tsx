"use client";

import Link from "next/link";
import { useState } from "react";
import { pctText } from "../../analytics/breakdown";
import { percentLabel } from "../../analytics/kpis";
import { initials, money } from "../../format";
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
  const sorted = [...breakdown.specialists].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name, "uk"));
  const shown = all ? sorted : sorted.slice(0, LIMIT);
  return (
    <OverviewCard className="flex h-full flex-col gap-4 !p-0">
      <div className="px-6 pt-6">
        <h2 className="t-hl-sm text-(--ink)">Продуктивність спеціалістів</h2>
        <p className="t-body-sm mt-1 text-(--outline)">Сортування за виручкою</p>
      </div>
      {sorted.length === 0 ? (
        <p className="t-body-md m-0 px-6 pb-6 text-(--on-surface-variant)">За цей період немає записів і доступних годин.</p>
      ) : (
        <>
          <div className="overflow-x-auto" role="region" aria-label="Продуктивність спеціалістів, таблиця" tabIndex={0}>
            <table className="w-full border-collapse text-left" style={{ minWidth: 640 }}>
              <caption className="sr-only">Продуктивність спеціалістів за період</caption>
              <thead>
                <tr className="bg-(--surface-low)">
                  <th scope="col" className={TH}>Спеціаліст</th>
                  <th scope="col" className={TH}>Топ-категорія</th>
                  <th scope="col" className={TH}>Записи</th>
                  <th scope="col" className={TH}>Завантаження</th>
                  <th scope="col" className={`${TH} text-right`}>Виручка</th>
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
                          <span className="t-label-lg">{s.isActive ? s.name : `${s.name} (неактивний)`}</span>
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
                        {s.rebookRate !== null ? <div className="t-body-sm text-(--outline)">{pctText(s.rebookRate)} повторних</div> : null}
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-2">
                          <span role="img" aria-label={`Завантаження ${percentLabel(s.load, 0)}`} className="block h-1.5 w-20 overflow-hidden rounded-full bg-(--surface-container-high)">
                            <span className="block h-full rounded-full bg-(--accent)" style={{ width: `${loadPct}%` }} />
                          </span>
                          <span className="t-label-md text-(--on-surface-variant)">{percentLabel(s.load, 0)}</span>
                        </span>
                      </td>
                      <td className="t-label-lg px-3 py-3 text-right text-(--ink)">{money(s.revenue)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="t-body-sm flex flex-wrap items-center justify-between gap-2 border-t border-(--line) px-6 py-3 text-(--outline)">
            <span>
              Показано {shown.length} із {sorted.length}
            </span>
            {sorted.length > LIMIT ? (
              <button type="button" onClick={() => setAll((v) => !v)} className="t-label-lg min-h-11 cursor-pointer border-0 bg-transparent px-2 text-(--accent) underline underline-offset-4">
                {all ? "Згорнути" : "Показати всіх"}
              </button>
            ) : null}
          </div>
        </>
      )}
    </OverviewCard>
  );
}
