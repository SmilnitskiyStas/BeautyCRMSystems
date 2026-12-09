"use client";

import { useState } from "react";
import { useBatches } from "../hooks/use-inventory";
import { BATCH_TONE, expiryLabel, formatYmd } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import { todayInZone } from "../../beauty-shared/zone-time";
import type { BatchStatus } from "../inventory/types";
import { InventoryPage, LoadMore, LocationChips, locationName } from "./inventory-parts";
import { Badge, Card, Chip, EmptyState, QueryState, Table, TD } from "./ui";

type StatusFilter = BatchStatus | "all";
const FILTERS: StatusFilter[] = ["active", "expiring", "expired", "empty", "all"];

const ROW_TINT: Record<BatchStatus, string> = { active: "", expiring: "bg-[#FFF8E6]", expired: "bg-[#FDEBEB]", empty: "text-(--muted)" };

/** `/beauty/inventory/batches`: партії у порядку FEFO; наближення й прострочення позначені текстом і кольором (не лише кольором). */
export function InventoryBatchesScreen() {
  const inv = useInventoryText();
  const t = inv.t;
  const [location, setLocation] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>("active");
  const q = useBatches({ ...(location ? { locationId: location } : {}), status, take: 50 });

  return (
    <InventoryPage title={t("section.batches")} subtitle={t("batches.subtitle")}>
      {(scope) => {
        const tzOf = (id: string) => scope.locations.find((l) => l.id === id)?.timezone;
        return (
          <>
            <LocationChips locations={scope.locations} value={location} onChange={setLocation} />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("batches.statusGroup")}>
              {FILTERS.map((f) => (
                <Chip key={f} variant="soft" pressed={status === f} onClick={() => setStatus(f)}>
                  {t(`batches.filter.${f}`)}
                </Chip>
              ))}
            </div>
            <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
              {q.items.length === 0 ? (
                <Card>
                  <EmptyState>{t("batches.empty")}</EmptyState>
                </Card>
              ) : (
                <Card>
                  <Table
                    caption={t("batches.caption")}
                    headers={[t("shared.product"), t("shared.location"), t("batches.lot"), t("batches.received"), t("batches.expiry"), t("batches.balance"), ...(scope.costs !== "none" ? [t("batches.unitPrice")] : []), t("shared.status")]}
                    minWidth={900}
                  >
                    {q.items.map((b) => {
                      return (
                        <tr key={b.id} className={`border-t border-(--line) ${ROW_TINT[b.status]}`}>
                          <th scope="row" className={`${TD} text-left font-semibold`}>
                            {b.product.name}
                          </th>
                          <td className={TD}>{locationName(scope.locations, b.locationId)}</td>
                          <td className={TD}>{b.lotNumber ?? "—"}</td>
                          <td className={TD}>{formatYmd(b.receivedAt.slice(0, 10))}</td>
                          <td className={TD}>
                            {b.expiresOn ? formatYmd(b.expiresOn) : "—"}
                            <span className="block text-[13px] text-(--muted)">{expiryLabel(b.expiresOn, todayInZone(tzOf(b.locationId), new Date()), t)}</span>
                          </td>
                          <td className={TD}>
                            {inv.quantity(b.quantity, b.product.unit)}
                            <span className="block text-[13px] text-(--muted)">{t("batches.of", { quantity: inv.quantity(b.initialQuantity, b.product.unit) })}</span>
                          </td>
                          {scope.costs !== "none" ? <td className={TD}>{b.unitCost === null || b.unitCost === undefined ? "—" : inv.money(b.unitCost)}</td> : null}
                          <td className={TD}>
                            <Badge tone={BATCH_TONE[b.status]}>{t(`batchStatus.${b.status}`)}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                  <div className="mt-3">
                    <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={q.items.length} />
                  </div>
                </Card>
              )}
            </QueryState>
          </>
        );
      }}
    </InventoryPage>
  );
}
