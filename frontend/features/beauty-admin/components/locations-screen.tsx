"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { accessOf } from "@/features/beauty-auth/access";
import { canEditLocations } from "@/features/beauty-auth/permissions";
import { useManagedLocations, useStaff } from "../hooks/use-beauty-admin";
import { closedWeekdaysLabel, countActiveStaff, locationHoursLabel } from "../location-hours";
import type { BeautyLocation, StaffMember } from "../types";
import { LocationForm } from "./location-form";
import { LocationAvatar } from "./location-logo";
import { Badge, Card, EmptyState, PrimaryButton, PageHeader, QueryState } from "./ui";

/** Картка закладу у списку: лише перегляд (§18.3), налаштування - на сторінці закладу. */
function LocationCard({ l, staff }: { l: BeautyLocation; staff: StaffMember[] | undefined }) {
  const t = useT("locations");
  const ts = useT("staff");
  const active = l.isActive !== false;
  const hasHours = l.workingHours != null;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <LocationAvatar location={l} />
          <h2 className="min-w-0 text-base font-semibold break-words">{l.name}</h2>
        </div>
        {active ? <Badge tone="ok">{t("status.active")}</Badge> : <Badge tone="neutral">{t("status.inactive")}</Badge>}
      </div>
      <dl className="m-0 flex flex-col gap-1.5 text-sm">
        <div className="flex gap-2">
          <dt className="w-28 flex-none text-(--muted)">{t("fields.address")}</dt>
          <dd className="m-0 min-w-0 break-words">{l.address || "—"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-28 flex-none text-(--muted)">{t("fields.phone")}</dt>
          <dd className="m-0 min-w-0 break-words">{l.phone || "—"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-28 flex-none text-(--muted)">{t("list.staffCount")}</dt>
          <dd className="m-0 min-w-0">{staff ? countActiveStaff(staff, l.id) : "—"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-28 flex-none text-(--muted)">{t("list.hours")}</dt>
          <dd className={`m-0 min-w-0 break-words ${hasHours ? "" : "text-(--muted)"}`}>
            {hasHours ? t("list.works", { hours: locationHoursLabel(l, ts) }) : locationHoursLabel(l, ts)}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-28 flex-none text-(--muted)">{t("list.closed")}</dt>
          <dd className="m-0 min-w-0">{closedWeekdaysLabel(l.closedWeekdays, ts)}</dd>
        </div>
      </dl>
      <div>
        <PrimaryButton href={`/beauty/locations/${encodeURIComponent(l.id)}`} aria-label={t("list.openAria", { name: l.name })}>
          {t("list.open")}
        </PrimaryButton>
      </div>
    </li>
  );
}

export function LocationsScreen() {
  const t = useT("locations");
  const fmt = useFormat();
  const { user } = useAuth();
  const router = useRouter();
  const isManager = accessOf(user).can("locations.access", "all");
  const canEdit = canEditLocations(user);
  const q = useManagedLocations(isManager);
  const staff = useStaff(isManager);
  const [adding, setAdding] = useState(false);

  if (!isManager) {
    return (
      <>
        <PageHeader title={t("list.title")} />
        <Card>
          <p className="text-sm">{t("list.noAccess")}</p>
        </Card>
      </>
    );
  }

  const sorted = [...(q.data ?? [])].sort(
    (a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || fmt.collator().compare(a.name, b.name),
  );

  return (
    <>
      <PageHeader
        title={t("list.title")}
        subtitle={t("list.subtitle")}
        actions={adding || !canEdit ? null : <PrimaryButton onClick={() => setAdding(true)}>{t("add")}</PrimaryButton>}
      />
      {adding ? (
        <LocationForm
          location={null}
          onClose={() => setAdding(false)}
          onCreated={(created) => router.push(`/beauty/locations/${encodeURIComponent(created.id)}`)}
        />
      ) : null}
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {sorted.length === 0 ? (
          <Card>
            <EmptyState>{t("list.empty")}</EmptyState>
          </Card>
        ) : (
          <ul className="m-0 grid list-none gap-4 p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))" }} aria-label={t("list.title")}>
            {sorted.map((l) => (
              <LocationCard key={l.id} l={l} staff={staff.data} />
            ))}
          </ul>
        )}
      </QueryState>
    </>
  );
}
