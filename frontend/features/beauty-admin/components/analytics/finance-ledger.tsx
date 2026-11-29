import { PAYMENT_LABEL, paymentRows, pctText, share } from "../../analytics/breakdown";
import { money, moneyExact, percentValue } from "../../format";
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
  const pay = paymentRows(breakdown);
  const hasCosts = totals.netIncome !== undefined;
  return (
    <OverviewCard className="flex flex-col gap-5">
      <div>
        <h2 className="t-hl-sm text-(--ink)">Фінансовий журнал</h2>
        <p className="t-body-sm mt-1 text-(--outline)">Завершені записи за період</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Tile id="revenue" label="Виручка від послуг" value={moneyExact(totals.revenue)} note={`завершено: ${totals.completed}`} />
        <Tile
          id="discounts"
          label="Знижки"
          tone="bad"
          value={breakdown.discountTotal > 0 ? `−${moneyExact(breakdown.discountTotal)}` : moneyExact(0)}
          note={totals.revenue > 0 ? `${pctText(share(breakdown.discountTotal, totals.revenue))} від виручки` : undefined}
        />
        {hasCosts ? (
          <>
            <Tile id="payout" label="Виплати майстрам" value={moneyExact(totals.masterPayout ?? 0)} />
            <Tile id="cost" label="Собівартість" value={moneyExact(totals.cost ?? 0)} />
            <Tile id="net" label="Чистий дохід" tone={(totals.netIncome ?? 0) < 0 ? "bad" : "good"} value={moneyExact(totals.netIncome ?? 0)} note={`маржа ${percentValue(totals.marginPercent)}`} />
          </>
        ) : null}
      </div>
      {pay.length > 0 ? (
        <div className={`flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-(--line) ${SHADOW_SM}`} data-testid="payment-split">
          <span className="t-label-sm tracking-wider text-(--outline) uppercase">Розподіл за способом оплати</span>
          <div role="img" aria-label={`Способи оплати: ${pay.map((p) => `${PAYMENT_LABEL[p.method]} ${pctText(p.share)}`).join(", ")}`} className="flex h-2 overflow-hidden rounded-full bg-(--surface-container-high)">
            {pay.map((p) => (
              <div key={p.method} className={p.method === "card" ? "bg-(--accent)" : "bg-(--secondary)"} style={{ width: `${p.share * 100}%` }} />
            ))}
          </div>
          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
            {pay.map((p) => (
              <li key={p.method} className="flex items-center justify-between gap-3">
                <span className="t-label-lg flex items-center gap-2 text-(--ink)">
                  <span aria-hidden="true" className={`size-2.5 rounded-full ${p.method === "card" ? "bg-(--accent)" : "bg-(--secondary)"}`} />
                  {PAYMENT_LABEL[p.method]}
                </span>
                <span className="t-label-lg text-(--ink)">
                  {money(p.revenue)} <span className="text-(--outline)">· {pctText(p.share)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </OverviewCard>
  );
}
