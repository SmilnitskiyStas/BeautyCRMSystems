"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canViewInventory, seesOnlyOwnCalendar } from "@/features/beauty-auth/permissions";
import { initials } from "../../format";
import { useStaff } from "../../hooks/use-beauty-admin";
import { useStaffAlerts } from "../../hooks/use-staff-alerts";
import { alertSummary } from "../../inventory/logic";
import { useInventoryText } from "../../use-i18n-helpers";
import type { LocationId, Overview } from "../../types";
import { Icon } from "../icons";
import { EmptyState } from "../ui";
import { OverviewCard } from "./card";
import { worksAt } from "./week-planner";

/** Активні спеціалісти й кількість їхніх сьогоднішніх записів. Графіка зміни, рейтингів і слотів в API немає. */
export function SpecialistsOnDuty({ rows, location = null }: { rows: Overview["rows"]; location?: LocationId | null }) {
  const { user } = useAuth();
  const allowed = !seesOnlyOwnCalendar(user);
  const staff = useStaff(allowed);
  const t = useT("overview");
  const tc = useT("common");
  if (!allowed || !staff.data) return null;
  const active = staff.data.filter((m) => m.isActive && worksAt(m, location));
  if (active.length === 0) return null;
  return (
    <OverviewCard className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="t-title-md text-(--ink)">{t("duty.title")}</h2>
        <Link href="/beauty/staff" className="t-label-sm inline-flex min-h-11 items-center tracking-wider text-(--accent) uppercase no-underline hover:underline md:min-h-0">
          {t("duty.all")}
        </Link>
      </div>
      <ul className="flex flex-col gap-4">
        {active.slice(0, 6).map((m) => {
          const n = rows.filter((r) => r.specialistId === m.id).length;
          return (
            <li key={m.id} className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <div aria-hidden="true" className="relative flex size-10 flex-none items-center justify-center rounded-full bg-(--surface-container) t-label-lg text-(--accent)">
                  {initials(m.name)}
                  <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-(--accent) ring-2 ring-white" />
                </div>
                <div className="flex min-w-0 flex-col">
                  <Link href={`/beauty/staff/${m.id}`} className="t-label-lg truncate text-(--ink) no-underline hover:underline">
                    {m.name}
                  </Link>
                  {m.position ? <span className="truncate text-xs leading-[18px] text-(--outline)">{m.position}</span> : null}
                </div>
              </div>
              <span className="t-label-md flex-none text-right text-(--ink)">
                {tc("counts.visits", { count: n })}
              </span>
            </li>
          );
        })}
      </ul>
    </OverviewCard>
  );
}

/** Активні сповіщення складу (низькі залишки, терміни). Блок зникає без права/модуля або при помилці. */
export function SalonAlerts({ location = null }: { location?: LocationId | null }) {
  const { user } = useAuth();
  const allowed = canViewInventory(user);
  const t = useT("overview");
  const { t: inventoryT } = useInventoryText();
  const alerts = useStaffAlerts({ status: "active", take: 5, ...(location ? { locationId: location } : {}) }, allowed);
  if (!allowed || alerts.isError || alerts.isPending) return null;
  const shown = alerts.items.slice(0, 5);
  const urgent = (a: (typeof shown)[number]) => a.kind !== "expiring" || a.daysBucket === 0;
  const urgentCount = shown.filter(urgent).length;
  return (
    <OverviewCard className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Icon name="bolt" size={18} className="text-(--secondary)" />
          <h2 className="t-title-md text-(--ink)">{t("alerts.title")}</h2>
        </div>
        {urgentCount > 0 ? <span className="t-label-sm flex-none rounded-full bg-(--error-container) px-2 py-0.5 font-semibold text-(--on-error-container)"><span className="whitespace-nowrap">{t("alerts.urgent", { count: urgentCount })}</span></span> : null}
      </div>
      {shown.length === 0 ? (
        <EmptyState>{t("alerts.empty")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((a) => (
            <li key={a.id} className="flex items-start gap-2 rounded-lg bg-(--surface-low) p-2">
              <div className={`mt-0.5 flex size-8 flex-none items-center justify-center rounded-lg ${urgent(a) ? "bg-(--error-container) text-(--on-error-container)" : "bg-(--secondary-fixed)/60 text-(--secondary)"}`}>
                <Icon name="box" size={16} />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="t-label-md font-medium text-(--ink)">{a.product.name}</span>
                <p className="t-body-sm text-(--outline)">{alertSummary(a, inventoryT)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link href="/beauty/inventory/alerts" className="t-label-sm inline-flex min-h-11 items-center font-semibold text-(--accent) no-underline hover:underline md:min-h-0">
        {t("alerts.all")}
      </Link>
    </OverviewCard>
  );
}
