"use client";

import { useState } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { useLocations, useOverview } from "../hooks/use-beauty-admin";
import type { LocationId } from "../types";
import { Icon } from "./icons";
import { useKpiItems } from "./kpi-items";
import { PrimaryButton, QueryState } from "./ui";
import { OnboardingChecklist } from "./onboarding-checklist";
import { OverviewKpis } from "./overview/kpi-cards";
import { SalonAlerts, SpecialistsOnDuty } from "./overview/side-panels";
import { TodayQueue } from "./overview/today-queue";
import { WeekPlanner } from "./overview/week-planner";

export function OverviewScreen() {
  const [location, setLocation] = useState<LocationId | null>(null);
  const { user } = useAuth();
  const t = useT("overview");
  const fmt = useFormat();
  const kpiItems = useKpiItems();
  const locations = useLocations();
  const overview = useOverview(location);
  // Веб-запис потребує slug бізнесу, якого адмінка не знає: ведемо за публічним кодом закладу (вибраного, інакше першого).
  const code = (locations.data?.find((l) => l.id === location) ?? locations.data?.find((l) => l.publicCode))?.publicCode;
  const bookHref = code ? `/l/${encodeURIComponent(code)}/book` : "/book";

  const pill = "t-label-md flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-4 py-2 md:min-h-0 shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors";
  const chip = (on: boolean) => `${pill} ${on ? "bg-(--primary-container) text-(--on-primary-container)" : "bg-white text-(--ink) hover:bg-(--surface-container-high)"}`;
  return (
    <div className="flex flex-col gap-6 pb-24 md:gap-10 lg:pb-0">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div className="flex min-w-0 flex-col gap-1 lg:min-w-[30rem]">
          <div className="t-label-sm flex items-center gap-2 tracking-widest text-(--outline) uppercase">
            <span>{t("workspace")}</span>
            <span aria-hidden="true" className="inline-block size-1 rounded-full bg-(--outline-variant)" />
            <span className="text-(--accent)">{overview.data ? fmt.calendarDate(overview.data.date, { day: "numeric", month: "long" }) : t("network")}</span>
          </div>
          <h1 className="t-hl-lg tracking-tight break-words text-(--ink)">{t("greeting", { name: user.fullName })}</h1>
          <p className="t-body-md max-w-xl text-(--on-surface-variant)">{t("intro")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("location")}>
            <button type="button" aria-pressed={location === null} onClick={() => setLocation(null)} className={chip(location === null)}>
              <Icon name="filter" size={18} className={location === null ? "" : "text-(--accent)"} />
              {t("allLocations")}
            </button>
            {locations.data?.map((l) => (
              <button key={l.id} type="button" aria-pressed={location === l.id} onClick={() => setLocation(l.id)} className={chip(location === l.id)}>
                {l.name}
              </button>
            ))}
          </div>
          {user.role === "specialist" ? null : (
            <PrimaryButton href={bookHref}>
              <Icon name="plus-circle" size={18} />
              {t("newAppointment")}
            </PrimaryButton>
          )}
        </div>
      </div>
      <OnboardingChecklist />
      <QueryState isPending={overview.isPending} isError={overview.isError} onRetry={() => overview.refetch()}>
        {overview.data ? (
          <>
            <OverviewKpis items={kpiItems(overview.data.kpis)} />
            <WeekPlanner location={location} />
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-5">
              <div className="min-w-0 lg:col-span-8">
                <TodayQueue overview={overview.data} />
              </div>
              <div className="flex min-w-0 flex-col gap-4 lg:col-span-4">
                <SpecialistsOnDuty rows={overview.data.rows} location={location} />
                <SalonAlerts location={location} />
              </div>
            </div>
          </>
        ) : null}
      </QueryState>
    </div>
  );
}
