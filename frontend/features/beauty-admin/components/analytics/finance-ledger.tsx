"use client";

import { paymentRows, pctText, share } from "../../analytics/breakdown";
import { useAnalyticsText } from "../../use-i18n-helpers";
import type { NetworkBreakdown, NetworkTotals } from "../../types";
import { OverviewCard, SHADOW_SM } from "../overview/card";

function Tile({ label, value, note, tone = "ink", id }: { label: string; value: string; note?: string; tone?: "ink" | "bad" | "good"; id: string }) {
  const color = tone === "bad" ? "text-[#9B1C1C]" : tone === "good" ? "text-[#145A32]" : "text-(--ink)";
  return (
    <div data-tile={id} className="flex flex-col gap-1 rounded-xl bg-(--surface-low) p-4">
      <span className="t-label-sm tracking-wider text-(--outline) uppercase">{label}</span>
      <span className={`t-hl-sm ${color}`}>{value}</span>
      {note ? <span className="t-body-sm text-(--outline)">{note}</span> : null}
    </div>
  );
}

/**
 * «Фінансовий журнал»: виручка, знижки, а виплати/собівартість/чистий дохід - лише якщо backend віддав ці поля
 * (право `revenue.costs`); без них плиток немає. Способи оплати - з `payments`.
 */
export function FinanceLedger({ totals, breakdown }: { totals: NetworkTotals; breakdown: NetworkBreakdown }) {
  const { t, fmt } = useAnalyticsText();
  const pay = paymentRows(breakdown);
  const hasCosts = totals.netIncome !== undefined;
  return (
    <OverviewCard className="flex flex-col gap-5">
      <div>
        <h2 className="t-hl-sm text-(--ink)">{t("ledger.title")}</h2>
        <p className="t-body-sm mt-1 text-(--outline)">{t("ledger.subtitle")}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Tile id="revenue" label={t("ledger.serviceRevenue")} value={fmt.moneyExact(totals.revenue)} note={t("kpi.completedNote", { count: totals.completed })} />
        <Tile
          id="discounts"
          label={t("ledger.discounts")}
          tone="bad"
          value={breakdown.discountTotal > 0 ? `−${fmt.moneyExact(breakdown.discountTotal)}` : fmt.moneyExact(0)}
          note={totals.revenue > 0 ? t("ledger.ofRevenue", { share: pctText(share(breakdown.discountTotal, totals.revenue)) }) : undefined}
        />
        {hasCosts ? (
          <>
            <Tile id="payout" label={t("ledger.payouts")} value={fmt.moneyExact(totals.masterPayout ?? 0)} />
            <Tile id="cost" label={t("ledger.cost")} value={fmt.moneyExact(totals.cost ?? 0)} />
            <Tile id="net" label={t("kpi.netIncome")} tone={(totals.netIncome ?? 0) < 0 ? "bad" : "good"} value={fmt.moneyExact(totals.netIncome ?? 0)} note={t("kpi.marginNote", { value: fmt.percent(totals.marginPercent) })} />
          </>
        ) : null}
      </div>
      {pay.length > 0 ? (
        <div className={`flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-(--line) ${SHADOW_SM}`} data-testid="payment-split">
          <span className="t-label-sm tracking-wider text-(--outline) uppercase">{t("ledger.paymentSplit")}</span>
          <div role="img" aria-label={t("ledger.paymentAria", { list: pay.map((p) => `${t(`payment.${p.method}`)} ${pctText(p.share)}`).join(", ") })} className="flex h-2 overflow-hidden rounded-full bg-(--surface-container-high)">
            {pay.map((p) => (
              <div key={p.method} className={p.method === "card" ? "bg-(--accent)" : "bg-(--secondary)"} style={{ width: `${p.share * 100}%` }} />
            ))}
          </div>
          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
            {pay.map((p) => (
              <li key={p.method} className="flex items-center justify-between gap-3">
                <span className="t-label-lg flex items-center gap-2 text-(--ink)">
                  <span aria-hidden="true" className={`size-2.5 rounded-full ${p.method === "card" ? "bg-(--accent)" : "bg-(--secondary)"}`} />
                  {t(`payment.${p.method}`)}
                </span>
                <span className="t-label-lg text-(--ink)">
                  {fmt.money(p.revenue)} <span className="text-(--outline)">· {pctText(p.share)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </OverviewCard>
  );
}
