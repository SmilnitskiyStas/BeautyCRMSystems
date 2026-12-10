"use client";

import { useState } from "react";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useT } from "@/lib/i18n";
import { presetRange, type RangePreset } from "../analytics/ranges";
import { todayIso } from "../format";
import { useMyRevenue } from "../hooks/use-team";
import { Card, Chip, QueryState } from "./ui";

const PRESETS = [
  { id: "month", label: "myRevenue.month" },
  { id: "prev_month", label: "myRevenue.prevMonth" },
  { id: "30d", label: "myRevenue.days30" },
] as const satisfies readonly { id: RangePreset; label: string }[];

/** «Мій виторг» (`revenue.view = own`, §30.9.7): лише власні завершені візити, без собівартості, виплат і даних інших. */
export function MyRevenueCard() {
  const t = useT("overview");
  const fmt = useFormat();
  const errors = useErrorText();
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["id"]>("month");
  const range = presetRange(preset, todayIso());
  const q = useMyRevenue(range.from, range.to);
  const d = q.data;
  return (
    <Card className="flex flex-col gap-3" >
      <h2 className="m-0 text-lg font-semibold">{t("myRevenue.title")}</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("myRevenue.period")}>
        {PRESETS.map((p) => (
          <Chip key={p.id} pressed={preset === p.id} onClick={() => setPreset(p.id)}>
            {t(p.label)}
          </Chip>
        ))}
      </div>
      <div aria-live="polite">
        <QueryState isPending={q.isPending} isError={false} >
          {q.isError ? (
            <p role="alert" className="m-0 text-sm text-[#8A1F1F]">
              {errors.error(q.error, t("myRevenue.loadFailed"))}
            </p>
          ) : d ? (
            <div className="flex flex-col gap-2" data-testid="my-revenue">
              {d.specialistId === null ? (
                <p role="note" className="m-0 text-sm text-(--muted)">
                  {t("myRevenue.unlinked")}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-x-8 gap-y-1">
                <div>
                  <div className="text-[13px] text-(--muted)">{t("myRevenue.visits")}</div>
                  <div className="text-xl font-semibold" data-testid="my-revenue-count">{d.completed}</div>
                </div>
                <div>
                  <div className="text-[13px] text-(--muted)">{t("myRevenue.revenue")}</div>
                  <div className="text-xl font-semibold" data-testid="my-revenue-sum">{fmt.moneyExact(d.revenue)}</div>
                </div>
              </div>
              {d.byLocation.length > 0 ? (
                <ul className="m-0 list-none p-0 text-sm" aria-label={t("myRevenue.byLocation")}>
                  {d.byLocation.map((l) => (
                    <li key={l.locationId} className="flex justify-between gap-3 border-t border-(--line) py-1.5">
                      <span>{l.name}</span>
                      <span>
                        {l.completed} · {fmt.moneyExact(l.revenue)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="m-0 text-[13px] text-(--muted)">{t("myRevenue.note")}</p>
            </div>
          ) : null}
        </QueryState>
      </div>
    </Card>
  );
}
