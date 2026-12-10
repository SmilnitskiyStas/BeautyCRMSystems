"use client";

import { useState } from "react";
import { useMovements } from "../hooks/use-inventory";
import { movementLabel, isYmd } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import type { MovementType } from "../inventory/types";
import { saleMovementLabel } from "../inventory/orders";
import Link from "next/link";
import { InputField, InventoryPage, LoadMore, LocationChips, SelectField, locationName } from "./inventory-parts";
import { Card, EmptyState, QueryState, Table, TD } from "./ui";

/** `/beauty/inventory/movements`: журнал рухів (append-only). Діапазон ≤ 366 діб; за замовчуванням останні 30 діб. */
export function InventoryMovementsScreen() {
  const inv = useInventoryText();
  const t = inv.t;
  const [location, setLocation] = useState<string | null>(null);
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const rangeOk = (from === "" || isYmd(from)) && (to === "" || isYmd(to)) && !(from && to && from > to);
  const q = useMovements(
    {
      ...(location ? { locationId: location } : {}),
      ...(type ? { type: type as MovementType } : {}),
      ...(from && isYmd(from) ? { from: `${from}T00:00:00Z` } : {}),
      ...(to && isYmd(to) ? { to: `${to}T23:59:59Z` } : {}),
      take: 50,
    },
    rangeOk,
  );

  return (
    <InventoryPage title={t("section.movements")} subtitle={t("movements.subtitle")}>
      {(scope) => (
        <>
          <LocationChips locations={scope.locations} value={location} onChange={setLocation} />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label={t("movements.type")}
              value={type}
              onChange={setType}
              placeholder={t("movements.allTypes")}
              options={(["receipt", "write_off", "transfer_out", "transfer_in", "stocktake_adjust", "service_consumption", "sale", "sale_return"] as MovementType[]).map((m) => ({ value: m, label: t(`movement.${m}`) }))}
            />
            <InputField label={t("movements.from")} type="date" value={from} onChange={setFrom} />
            <InputField label={t("movements.to")} type="date" value={to} onChange={setTo} error={rangeOk ? undefined : t("shared.badDates")} hint={t("shared.last30")} />
          </div>
          <QueryState isPending={q.isPending && rangeOk} isError={q.isError} onRetry={() => q.refetch()}>
            {q.items.length === 0 ? (
              <Card>
                <EmptyState>{t("movements.empty")}</EmptyState>
              </Card>
            ) : (
              <Card>
                <Table caption={t("movements.caption")} headers={[t("movements.time"), t("shared.location"), t("movements.operation"), t("shared.product"), t("shared.quantity"), ...(scope.costs !== "none" ? [t("movements.unitPrice")] : []), t("movements.reasonNote"), t("movements.who")]} minWidth={980}>
                  {q.items.map((m) => (
                    <tr key={m.id} className="border-t border-(--line)">
                      <td className={TD}>{inv.fmt.dateTime(m.occurredAt, scope.locations.find((l) => l.id === m.locationId)?.timezone)}</td>
                      <td className={TD}>
                        {locationName(scope.locations, m.locationId)}
                        {m.counterpartLocationId ? (
                          <span className="block text-[13px] text-(--muted)">
                            {t(m.type === "transfer_out" ? "movements.toLocation" : "movements.fromLocation", { name: locationName(scope.locations, m.counterpartLocationId) })}
                          </span>
                        ) : null}
                      </td>
                      <td className={TD}>
                        {m.type === "sale" || m.type === "sale_return" ? saleMovementLabel(m.type, m.productOrderId, t) : movementLabel(m.type, m.isShortage, t)}
                        {m.productOrderId ? (
                          <Link href="/beauty/inventory/orders" className="block text-[13px] font-semibold text-(--accent) underline">
                            {t("movements.toOrders")}
                          </Link>
                        ) : null}
                      </td>
                      <td className={`${TD} font-semibold`}>{m.product.name}</td>
                      <td className={`${TD} whitespace-nowrap ${m.quantity < 0 ? "text-[#8A1F1F]" : "text-[#145A32]"}`}>{inv.signed(m.quantity, m.product.unit)}</td>
                      {scope.costs !== "none" ? <td className={TD}>{m.unitCost === null || m.unitCost === undefined ? "—" : inv.money(m.unitCost)}</td> : null}
                      <td className={TD}>
                        {[m.reason ? t(`reason.${m.reason}`) : null, m.note].filter(Boolean).join(": ") || "—"}
                      </td>
                      <td className={TD}>{m.createdBy?.name ?? t("movements.system")}</td>
                    </tr>
                  ))}
                </Table>
                <div className="mt-3">
                  <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={q.items.length} />
                </div>
              </Card>
            )}
          </QueryState>
        </>
      )}
    </InventoryPage>
  );
}
