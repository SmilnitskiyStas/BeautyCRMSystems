"use client";

import Link from "next/link";
import { useState } from "react";
import { useMarkAlertRead, useMarkAllAlertsRead, useStaffAlerts } from "../hooks/use-staff-alerts";
import { alertSummary, type InventoryT } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import type { AlertKind, AlertStatusFilter, StaffAlert } from "../inventory/types";
import { TelegramSettingsLink } from "./telegram-notifications-screen";
import { InventoryPage, LoadMore, LocationChips } from "./inventory-parts";
import { Badge, Card, Chip, EmptyState, QueryState, SecondaryButton, Table, TD } from "./ui";

const STATUS_FILTERS: AlertStatusFilter[] = ["active", "open", "read", "resolved", "all"];
const KIND_FILTERS: (AlertKind | null)[] = [null, "low_stock", "expiring", "shortage"];
const KIND_TONE = { low_stock: "wait", expiring: "promo", shortage: "promo" } as const;
const STATUS_TONE = { open: "now", read: "neutral", resolved: "ok" } as const;

/** Посилання «куди дивитись»: нестача й низький залишок - залишки, термін - партії; завжди ще й каталог товарів. */
function alertLinks(a: StaffAlert, t: InventoryT): { href: string; label: string }[] {
  const main = a.kind === "expiring" ? { href: "/beauty/inventory/batches", label: t("alerts.batchesLink", { name: a.product.name }) } : { href: "/beauty/inventory", label: t("alerts.stockLink", { name: a.location.name }) };
  return [main, { href: "/beauty/inventory/products", label: t("alerts.productLink", { name: a.product.name }) }];
}

function AlertsList({ status, kind, locationId }: { status: AlertStatusFilter; kind: AlertKind | null; locationId: string | null }) {
  const inv = useInventoryText();
  const t = inv.t;
  const q = useStaffAlerts({ status, ...(kind ? { kind } : {}), ...(locationId ? { locationId } : {}), take: 50 });
  const read = useMarkAlertRead();
  const readAll = useMarkAllAlertsRead();
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasOpen = q.items.some((a) => a.status === "open");

  const markOne = (a: StaffAlert) => {
    setError(null);
    setNote(null);
    read.mutate(a.id, {
      onSuccess: () => setNote(t("alerts.markedOne", { name: a.product.name })),
      onError: (e) => setError(inv.error(e)),
    });
  };
  const markAll = () => {
    setError(null);
    setNote(null);
    readAll.mutate(locationId ?? undefined, {
      onSuccess: (updated) => setNote(updated > 0 ? t("alerts.markedMany", { count: updated }) : t("alerts.noneNew")),
      onError: (e) => setError(inv.error(e)),
    });
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <SecondaryButton onClick={markAll} disabled={readAll.isPending || !hasOpen}>
          {readAll.isPending ? t("alerts.marking") : locationId ? t("alerts.markAllHere") : t("alerts.markAll")}
        </SecondaryButton>
        <p role="status" className="m-0 text-sm text-(--muted)">
          {note}
        </p>
      </div>
      {error ? (
        <p role="alert" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          {error}
        </p>
      ) : null}
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {q.items.length === 0 ? (
          <Card>
            <EmptyState>{t("alerts.empty")}</EmptyState>
          </Card>
        ) : (
          <Card>
            <Table caption={t("alerts.title")} headers={[t("alerts.kindState"), t("shared.location"), t("shared.product"), t("alerts.what"), t("shared.created"), t("shared.actions")]} minWidth={860}>
              {q.items.map((a) => (
                <tr key={a.id} data-testid="alert-row" className={`border-t border-(--line) align-top ${a.status === "open" ? "bg-[#FFF8E6]" : ""}`}>
                  <td className={TD}>
                    <span className="flex flex-col items-start gap-1.5">
                      <Badge tone={KIND_TONE[a.kind]}>{t(`alertKind.${a.kind}`)}</Badge>
                      <Badge tone={STATUS_TONE[a.status]}>{t(`alertStatus.${a.status}`)}</Badge>
                    </span>
                  </td>
                  <td className={TD}>{a.location.name}</td>
                  <th scope="row" className={`${TD} text-left font-semibold`}>
                    {a.product.name}
                  </th>
                  <td className={TD}>{alertSummary(a, t)}</td>
                  <td className={TD}>
                    {inv.fmt.dateTime(a.createdAt)}
                    {a.readBy ? <span className="block text-[13px] text-(--muted)">{t("alerts.readBy", { name: a.readBy.name })}</span> : null}
                  </td>
                  <td className={TD}>
                    <span className="flex flex-col items-start gap-1.5">
                      {a.status === "open" ? (
                        <SecondaryButton onClick={() => markOne(a)} disabled={read.isPending} aria-label={t("alerts.markAria", { kind: t(`alertKind.${a.kind}`), product: a.product.name, location: a.location.name })}>
                          {t("alerts.read")}
                        </SecondaryButton>
                      ) : null}
                      {alertLinks(a, t).map((l) => (
                        <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-(--accent) underline">
                          {l.label}
                        </Link>
                      ))}
                    </span>
                  </td>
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
  );
}

/** `/beauty/inventory/alerts` (§32.19): сповіщення складу - низький залишок, термін, нестача. Спільний стан «прочитано» на tenant. */
export function InventoryAlertsScreen() {
  const { t } = useInventoryText();
  const [status, setStatus] = useState<AlertStatusFilter>("active");
  const [kind, setKind] = useState<AlertKind | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  return (
    <InventoryPage title={t("alerts.title")} subtitle={t("alerts.subtitle")}>
      {(scope) => (
        <>
          <TelegramSettingsLink />
          <LocationChips locations={scope.locations} value={location} onChange={setLocation} />
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("alerts.stateGroup")}>
            {STATUS_FILTERS.map((f) => (
              <Chip key={f} pressed={status === f} onClick={() => setStatus(f)} variant="soft">
                {t(`alerts.filter.${f}`)}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("alerts.kindGroup")}>
            {KIND_FILTERS.map((f) => (
              <Chip key={f ?? "all"} pressed={kind === f} onClick={() => setKind(f)} variant="soft">
                {f ? t(`alertKind.${f}`) : t("alerts.allKinds")}
              </Chip>
            ))}
          </div>
          <AlertsList key={`${status}|${kind}|${location}`} status={status} kind={kind} locationId={location} />
        </>
      )}
    </InventoryPage>
  );
}
