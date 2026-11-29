import Link from "next/link";
import type { AppointmentStatus, ClientTag, Overview } from "../../types";
import { money } from "../../format";
import { useServiceCategories, useServices } from "../../hooks/use-beauty-admin";
import { Icon } from "../icons";
import { EmptyState, SecondaryButton, STATUS_VIEW } from "../ui";
import { OverviewCard, SHADOW_SM } from "./card";
import { categoryColorWith, savedColorMap } from "./category-color";

const STATUS_PILL: Record<AppointmentStatus, string> = {
  completed: "bg-(--primary-fixed)/60 text-(--accent)",
  confirmed: "bg-(--primary-fixed)/60 text-(--accent)",
  in_progress: "bg-(--secondary-fixed)/50 text-(--secondary)",
  pending: "bg-(--surface-container-highest) text-(--on-surface-variant)",
  cancelled: "bg-(--surface-container-highest) text-(--on-surface-variant)",
  no_show: "bg-(--surface-container-highest) text-(--on-surface-variant)",
};

const TAG_PILL: Record<Exclude<ClientTag, "sleep">, string> = {
  vip: "bg-(--secondary-fixed) text-(--on-secondary-fixed) font-medium",
  new: "bg-(--surface-container-high) text-(--outline)",
};
const TAG_LABEL = { vip: "VIP", new: "Новий" } as const;

const link = "no-underline hover:underline";

/** Кінець візиту «HH:MM» з локального початку й тривалості (за північ - по колу). */
function endTime(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  const t = (h * 60 + m + minutes) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** «Черга записів на сьогодні»: картки з `overview.rows`; ціна - лише коли вона є (потрібне `revenue.view`). */
export function TodayQueue({ overview }: { overview: Overview }) {
  const tags = new Map(overview.clients.map((c) => [c.id, c.tag]));
  const { rows } = overview;
  const categoryOf = new Map((useServices().data ?? []).map((s) => [s.id, s.category]));
  const saved = savedColorMap(useServiceCategories().data);
  return (
    <OverviewCard className="flex flex-col gap-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="t-hl-sm text-(--ink)">Черга записів на сьогодні</h2>
          {rows.length > 0 ? <span className="t-label-sm rounded-full bg-(--surface-container) px-2.5 py-0.5 text-(--on-surface-variant)">Записів: {rows.length}</span> : null}
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState>У цьому закладі сьогодні записів немає.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const st = STATUS_VIEW[r.status];
            const progress = r.status === "in_progress";
            const tag = r.clientId ? tags.get(r.clientId) : undefined;
            return (
              <li key={r.id} className="relative flex flex-col justify-between gap-4 overflow-hidden rounded-xl bg-(--surface-low) p-4 transition-colors hover:bg-(--surface-container) md:flex-row md:items-center">
                <span aria-hidden="true" className={`absolute top-0 bottom-0 left-0 w-1 ${categoryColorWith(r.serviceCategory ?? (r.serviceId ? categoryOf.get(r.serviceId) : undefined), saved)}`} />
                <div className="grid min-w-0 grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 md:flex md:gap-4">
                  <div className={`flex size-16 flex-none flex-col items-center justify-center rounded-xl bg-white ${SHADOW_SM}`}>
                    <span className={`t-title-md font-bold ${progress ? "text-(--secondary)" : "text-(--accent)"}`}>{r.time}</span>
                    {r.durationMinutes ? <span className="t-label-sm text-xs text-(--outline) md:text-[11px]">до {endTime(r.time, r.durationMinutes)}</span> : null}
                  </div>
                  <div className="contents md:flex md:min-w-0 md:flex-col">
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                      <span className="t-title-md font-semibold break-words text-(--ink)">
                        {r.clientId ? (
                          <Link href={`/beauty/clients/${r.clientId}`} className={link}>
                            {r.clientName}
                          </Link>
                        ) : (
                          r.clientName
                        )}
                      </span>
                      {tag && tag !== "sleep" ? <span className={`t-label-sm rounded-full px-2 py-0.5 text-xs md:text-[11px] ${TAG_PILL[tag]}`}>{TAG_LABEL[tag]}</span> : null}
                      {progress ? (
                        <span className="t-label-sm flex items-center gap-1 rounded-full bg-(--secondary-fixed)/50 px-2 py-0.5 text-xs text-(--secondary) md:text-[11px] motion-safe:animate-pulse">
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-(--secondary)" />
                          {STATUS_VIEW.in_progress.label}
                        </span>
                      ) : null}
                    </div>
                    <p className="t-body-md col-span-2 break-words text-(--on-surface-variant) md:col-auto">
                      {r.serviceName} ·{" "}
                      <span className="t-label-md text-(--ink)">
                        з{" "}
                        <Link href={`/beauty/staff/${r.specialistId}`} className={link}>
                          {r.specialistName}
                        </Link>
                      </span>
                    </p>
                    <div className="t-body-sm col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-(--outline) md:col-auto md:mt-1">
                      {r.durationMinutes ? <span>Тривалість: {r.durationMinutes} хв</span> : null}
                      <span>{r.locationName}</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1 md:flex-nowrap md:justify-end md:pt-0">
                  <div className="flex flex-wrap items-center gap-2 md:block md:text-right">
                    {typeof r.priceFinal === "number" ? <span className="t-title-md block font-bold text-(--ink)">{money(r.priceFinal)}</span> : null}
                    <span className={`t-label-sm inline-block rounded-full px-2.5 py-0.5 ${STATUS_PILL[r.status]}`}>{st.label}</span>
                  </div>
                  <div className="ml-auto flex items-center gap-1 md:ml-0">
                    <SecondaryButton href="/beauty/calendar">
                      Переглянути<span className="sr-only">: {r.clientName}, {r.time}</span>
                    </SecondaryButton>
                    <button type="button" disabled aria-disabled="true" aria-label={`Дії із записом: ${r.clientName}, ${r.time}`} title="Недоступно" className="rounded-lg p-3 text-(--outline) md:p-1.5 disabled:cursor-not-allowed">
                      <Icon name="more" size={20} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
