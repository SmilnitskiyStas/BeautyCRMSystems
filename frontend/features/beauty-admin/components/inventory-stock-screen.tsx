"use client";

import { useState } from "react";
import { useStock, useStockSummary } from "../hooks/use-inventory";
import { formatYmd, valueLabel } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import type { InventoryScope, StockRow } from "../inventory/types";
import { InputField, InventoryPage, LoadMore, LocationChips, locationName } from "./inventory-parts";
import { OperationDialog, type OperationKindForm } from "./inventory-operation-dialog";
import { SuccessBanner } from "./staff-parts";
import { Badge, Card, Chip, EmptyState, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";

type StateFilter = "all" | "low" | "expiring" | "out_of_stock";

function RowBadges({ r, soonDays }: { r: StockRow; soonDays: number }) {
  const { t } = useInventoryText();
  return (
    <span className="flex flex-wrap gap-1.5">
      {r.quantity === 0 ? <Badge tone="neutral">{t("stock.none")}</Badge> : null}
      {r.isLow && r.quantity > 0 ? <Badge tone="wait">{t("stock.low")}</Badge> : null}
      {r.shortageQuantity > 0 ? <Badge tone="promo">{r.balance < 0 ? t("stock.negative") : t("stock.hasShortage")}</Badge> : null}
      {r.expiredQuantity > 0 ? <Badge tone="promo">{t("stock.hasExpired")}</Badge> : null}
      {r.expiringQuantity > 0 ? <Badge tone="wait">{t("stock.expiringIn", { d: soonDays })}</Badge> : null}
      {!r.isEnabled ? <Badge tone="neutral">{t("stock.disabled")}</Badge> : null}
    </span>
  );
}

function LocationStock({ scope, locationId, search, state }: { scope: InventoryScope; locationId: string; search: string; state: StateFilter }) {
  const inv = useInventoryText();
  const t = inv.t;
  const q = useStock({
    locationId,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(state === "low" || state === "out_of_stock" ? { state } : {}),
    ...(state === "expiring" ? { expiringWithinDays: scope.expiringSoonDays } : {}),
    take: 50,
  });
  const rows = q.data?.items ?? [];
  const showValue = scope.costs !== "none";
  return (
    <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>{t("products.empty")}</EmptyState>
        </Card>
      ) : (
        <Card>
          <Table caption={t("stock.locationCaption")} headers={[t("shared.product"), t("stock.balance"), t("stock.minStock"), t("stock.nearest"), t("stock.state"), ...(showValue ? [t("stock.value")] : [])]} minWidth={760}>
            {rows.map((r) => (
              <tr key={r.product.id} className={`border-t border-(--line) ${r.isLow || r.shortageQuantity > 0 || r.expiredQuantity > 0 ? "bg-[#FFF8E6]" : ""}`}>
                <th scope="row" className={`${TD} text-left font-semibold`}>
                  {r.product.name}
                  {r.product.category ? <span className="block text-[13px] font-normal text-(--muted)">{r.product.category}</span> : null}
                </th>
                <td className={TD}>
                  {inv.quantity(r.quantity, r.product.unit)}
                  {r.shortageQuantity > 0 ? (
                    <span className="block text-[13px] font-semibold text-[#8A1F1F]" data-testid="stock-shortage">
                      {t("stock.shortageBalance", { shortage: inv.quantity(r.shortageQuantity, r.product.unit), balance: inv.balance(r.balance, r.product.unit) })}
                    </span>
                  ) : null}
                </td>
                <td className={TD}>{r.minStock !== null && r.minStock > 0 ? inv.quantity(r.minStock, r.product.unit) : "—"}</td>
                <td className={TD}>{formatYmd(r.nearestExpiresOn)}</td>
                <td className={TD}>
                  <RowBadges r={r} soonDays={scope.expiringSoonDays} />
                </td>
                {showValue ? <td className={TD}>{valueLabel(r.value, r.valueIncomplete, t, inv.fmt) ?? "—"}</td> : null}
              </tr>
            ))}
          </Table>
          <div className="mt-3">
            <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={rows.length} />
          </div>
        </Card>
      )}
    </QueryState>
  );
}

function SummaryStock({ scope, search, state }: { scope: InventoryScope; search: string; state: StateFilter }) {
  const inv = useInventoryText();
  const t = inv.t;
  const q = useStockSummary({ ...(search.trim() ? { search: search.trim() } : {}), ...(state === "low" ? { lowOnly: true } : {}), take: 50 });
  let rows = q.data?.items ?? [];
  if (state === "out_of_stock") rows = rows.filter((r) => r.totalQuantity === 0);
  const showValue = scope.costs !== "none";
  const locations = q.data?.locations ?? [];
  return (
    <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>{t("products.empty")}</EmptyState>
        </Card>
      ) : (
        <Card>
          <Table caption={t("stock.networkCaption")} headers={[t("shared.product"), t("stock.total"), t("stock.byLocation"), ...(showValue ? [t("stock.value")] : [])]} minWidth={680}>
            {rows.map((r) => (
              <tr key={r.product.id} className={`border-t border-(--line) ${r.isLowAnywhere ? "bg-[#FFF8E6]" : ""}`}>
                <th scope="row" className={`${TD} text-left font-semibold`}>
                  {r.product.name}
                  {r.isLowAnywhere ? <Badge tone="wait" className="ml-2">{t("stock.lowSomewhere")}</Badge> : null}
                </th>
                <td className={TD}>
                  {inv.quantity(r.totalQuantity, r.product.unit)}
                  {r.totalShortage > 0 ? <span className="block text-[13px] font-semibold text-[#8A1F1F]">{t("stock.shortage", { shortage: inv.quantity(r.totalShortage, r.product.unit) })}</span> : null}
                </td>
                <td className={TD}>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {r.locations.map((l) => (
                      <li key={l.locationId}>
                        {locationName(locations, l.locationId)}: {inv.quantity(l.quantity, r.product.unit)}
                        {l.shortageQuantity > 0 ? <span className="font-semibold text-[#8A1F1F]">{t("stock.locationShortage", { shortage: inv.quantity(l.shortageQuantity, r.product.unit), balance: inv.balance(l.balance, r.product.unit) })}</span> : null}
                        {l.isLow ? <span className="font-semibold text-[#7A4B00]">{t("stock.locationLow")}</span> : null}
                      </li>
                    ))}
                  </ul>
                </td>
                {showValue ? <td className={TD}>{valueLabel(r.value, r.valueIncomplete, t, inv.fmt) ?? "—"}</td> : null}
              </tr>
            ))}
          </Table>
          <div className="mt-3">
            <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={rows.length} />
          </div>
        </Card>
      )}
    </QueryState>
  );
}

/** `/beauty/inventory`: залишки. Чіпи «Усі заклади» (`/stock/summary`) + заклади зі scope; фільтри стану. */
export function InventoryStockScreen() {
  const { t } = useInventoryText();
  const [location, setLocation] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<StateFilter>("all");
  const [dialog, setDialog] = useState<OperationKindForm | null>(null);
  const [done, setDone] = useState<string | null>(null);

  return (
    <InventoryPage title={t("stock.title")} subtitle={t("stock.subtitle")}>
      {(scope) => {
        const canManageAny = scope.locations.some((l) => l.canManage);
        const manageableSelected = location === null ? canManageAny : scope.locations.find((l) => l.id === location)?.canManage === true;
        // «Закінчується термін» має сенс лише для окремого закладу (дата береться за його зоною).
        const filters: StateFilter[] = location === null ? ["all", "low", "out_of_stock"] : ["all", "low", "expiring", "out_of_stock"];
        const effective = filters.includes(state) ? state : "all";
        return (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <LocationChips locations={scope.locations} value={location} onChange={setLocation} />
              {canManageAny ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("stock.operations")}>
                  <PrimaryButton disabled={!manageableSelected} onClick={() => setDialog("receipt")}>
                    {t("stock.receipt")}
                  </PrimaryButton>
                  <SecondaryButton disabled={!manageableSelected} onClick={() => setDialog("write_off")}>
                    {t("stock.writeOff")}
                  </SecondaryButton>
                  <SecondaryButton disabled={!manageableSelected} onClick={() => setDialog("transfer")}>
                    {t("stock.transfer")}
                  </SecondaryButton>
                  <SecondaryButton href="/beauty/inventory/stocktakes">{t("stock.stocktake")}</SecondaryButton>
                </div>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,320px)_1fr] sm:items-end">
              <InputField label={t("products.search")} value={search} onChange={setSearch} />
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("stock.stateGroup")}>
                {filters.map((f) => (
                  <Chip key={f} pressed={effective === f} onClick={() => setState(f)} variant="soft">
                    {t(`stock.filter.${f}`)}
                  </Chip>
                ))}
              </div>
            </div>
            {done ? <SuccessBanner>{done}</SuccessBanner> : null}
            {location === null ? <SummaryStock scope={scope} search={search} state={effective} /> : <LocationStock scope={scope} locationId={location} search={search} state={effective} />}
            {dialog ? (
              <OperationDialog
                kind={dialog}
                scope={scope}
                defaultLocationId={location}
                onClose={() => setDialog(null)}
                onDone={() => setDone(t(`stock.done.${dialog}`))}
              />
            ) : null}
          </>
        );
      }}
    </InventoryPage>
  );
}
