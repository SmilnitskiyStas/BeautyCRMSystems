"use client";

import { useState, useSyncExternalStore } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { seesOnlyOwnCalendar } from "@/features/beauty-auth/permissions";
import { dayIndex, todayIso } from "../../format";
import { useLocations, useServiceCategories, useServices, useStaff, useWeekOverview } from "../../hooks/use-beauty-admin";
import { formatMoney } from "../../inventory/logic";
import { useFormat, useT } from "@/lib/i18n";
import type { AppointmentStatus, CalendarWeek, LocationId, StaffMember } from "../../types";
import { Icon } from "../icons";
import { ModalDialog } from "../modal-dialog";
import { Badge, PrimaryButton, SecondaryButton, STATUS_TONE } from "../ui";
import { OverviewCard, SHADOW_SM } from "./card";
import { categoryColorWith, savedColorMap, type SavedCategoryColors } from "./category-color";

export interface PlannerItem {
  id: string;
  time: string;
  clientName: string;
  serviceName: string;
  specialistName: string;
  serviceId: string;
  specialistId: string;
  clientId: string | null;
  locationId: string;
  startsAt: string;
  durationMinutes: number;
  status: AppointmentStatus;
  priceFinal?: number;
}

/** Кінець запису `HH:mm` = початок + тривалість (локальний час закладу, без зони). */
const endTime = (startsAt: string, minutes: number) => {
  const total = +startsAt.slice(11, 13) * 60 + +startsAt.slice(14, 16) + minutes;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 60) % 24)}:${p(total % 60)}`;
};

/** Зводить тижні кількох майстрів в один: записи по днях (пн..нд), без перерв, без дублів, за часом. */
export function aggregateWeek(weeks: CalendarWeek[], names: Record<string, string> = {}) {
  const first = weeks[0];
  const byDay: PlannerItem[][] = Array.from({ length: 7 }, () => []);
  const seen = new Set<string>();
  const startOf: Record<string, string> = {};
  for (const w of weeks) {
    for (const a of w.appointments) {
      if (a.kind === "break" || seen.has(a.id)) continue;
      const d = dayIndex(a.startsAt, w.weekStart);
      if (d < 0 || d > 6) continue;
      seen.add(a.id);
      startOf[a.id] = a.startsAt;
      byDay[d].push({
        id: a.id,
        time: a.startsAt.slice(11, 16),
        clientName: a.clientName,
        serviceName: a.serviceName,
        serviceId: a.serviceId,
        specialistId: a.specialistId,
        clientId: a.clientId,
        locationId: a.locationId,
        startsAt: a.startsAt,
        durationMinutes: a.durationMinutes,
        status: a.status,
        priceFinal: a.priceFinal,
        specialistName: names[a.specialistId] ?? w.masters.find((m) => m.id === a.specialistId)?.name ?? "",
      });
    }
  }
  byDay.forEach((list) => list.sort((x, y) => startOf[x.id].localeCompare(startOf[y.id])));
  return { weekStart: first?.weekStart ?? "", closed: first?.closedDays ?? [], byDay };
}

const addDays = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);

/** «Марко Вансе» -> «М. Вансе». */
export const shortName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length > 0 ? `${first[0]}. ${rest.join(" ")}` : first;
};

function AppointmentModal({ item, locationName, category, saved, onClose }: { item: PlannerItem; locationName: string; category?: string | null; saved: SavedCategoryColors; onClose: () => void }) {
  const fmt = useFormat();
  const t = useT("overview");
  const tCalendar = useT("calendar");
  const when = Number.isFinite(item.durationMinutes) && item.durationMinutes > 0 ? `${fmt.dateTime(item.startsAt)} – ${endTime(item.startsAt, item.durationMinutes)}` : fmt.dateTime(item.startsAt);
  const rows: [string, string][] = [
    [t("planner.when"), when],
    [t("planner.client"), item.clientName],
    [t("planner.master"), item.specialistName],
    [t("planner.location"), locationName],
  ];
  if (typeof item.priceFinal === "number") rows.push([t("planner.price"), formatMoney(item.priceFinal, fmt)]);
  return (
    <ModalDialog
      title={item.serviceName}
      onClose={onClose}
      actions={
        <>
          <PrimaryButton href={item.specialistId ? `/beauty/calendar?specialist=${encodeURIComponent(item.specialistId)}` : "/beauty/calendar"}>
            {t("planner.toCalendar")}
          </PrimaryButton>
          <SecondaryButton onClick={onClose}>{t("planner.close")}</SecondaryButton>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[item.status]}>{tCalendar(`status.${item.status}`)}</Badge>
        {category ? (
          <span className="t-label-sm inline-flex items-center gap-1.5 rounded-full bg-(--surface-container) px-2.5 py-0.5 text-(--on-surface-variant)">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${categoryColorWith(category, saved)}`} />
            {category}
          </span>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-(--outline)">{k}</dt>
              <dd className="m-0 font-medium text-(--ink)">{v}</dd>
            </div>
          ))}
      </dl>
    </ModalDialog>
  );
}

type Plan = ReturnType<typeof aggregateWeek>;

/** Мобільний вигляд: смуга днів (пн..нд) і записи вибраного дня на всю ширину. */
function MobileDays({ plan, days, selected, onSelect, todayIdx, categoryOf, saved, onOpen }: { plan: Plan; days: string[]; selected: number; onSelect: (i: number) => void; todayIdx: number; categoryOf: Map<string, string | null | undefined>; saved: SavedCategoryColors; onOpen: (id: string) => void }) {
  const t = useT("overview");
  const tCalendar = useT("calendar");
  const list = plan.byDay[selected] ?? [];
  const closed = list.length === 0 && Boolean(plan.closed[selected]);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-7 gap-1" role="group" aria-label={t("planner.weekDays")}>
        {plan.byDay.map((day, i) => {
          const [weekday, dayNum] = (days[i] ?? "").split(" ");
          const on = i === selected;
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              aria-label={i === todayIdx ? t("planner.todayDay", { day: `${weekday} ${dayNum}` }) : `${weekday} ${dayNum}`}
              onClick={() => onSelect(i)}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-0 py-1 ${on ? "bg-(--accent) text-white" : i === todayIdx ? "bg-(--accent)/10 text-(--accent)" : "bg-(--surface-low) text-(--on-surface-variant)"}`}
            >
              <span className="text-xs leading-4 uppercase">{weekday}</span>
              <span className="t-title-md font-semibold">{dayNum}</span>
              <span aria-hidden="true" className={`size-1 rounded-full ${day.length > 0 ? (on ? "bg-white" : "bg-(--accent)") : "bg-transparent"}`} />
            </button>
          );
        })}
      </div>
      {list.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={t("planner.dayList")}>
          {list.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onOpen(a.id)}
                className={`relative flex min-h-14 w-full items-start gap-3 overflow-hidden rounded-lg bg-white p-3 pl-4 text-left ${SHADOW_SM}`}
              >
                <span aria-hidden="true" className={`absolute top-0 bottom-0 left-0 w-1 ${categoryColorWith(categoryOf.get(a.serviceId), saved)}`} />
                <span className="t-title-md flex-none font-bold text-(--accent)">{a.time}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-label-lg font-semibold break-words text-(--ink)">{a.serviceName}</span>
                  <span className="t-body-sm break-words text-(--on-surface-variant)">{a.clientName}</span>
                  {a.specialistName ? <span className="t-body-sm break-words text-(--outline)">{a.specialistName}</span> : null}
                </span>
                <Badge tone={STATUS_TONE[a.status]}>{tCalendar(`status.${a.status}`)}</Badge>
              </button>
            </li>
          ))}
        </ul>
      ) : closed ? (
        <div className="flex flex-col items-center justify-center gap-1 py-6 text-center text-(--outline)">
          <Icon name="bed" size={20} />
          <span className="t-label-md">{t("planner.closed")}</span>
        </div>
      ) : (
        <p className="t-body-md py-6 text-center text-(--outline)">{t("planner.noRecords")}</p>
      )}
    </div>
  );
}

/** Майстер працює у закладі (активний зв'язок). Без вибраного закладу - усі. */
export const worksAt = (m: StaffMember, location: LocationId | null) => location === null || m.locations.some((l) => l.locationId === location && l.isActive !== false);

const MOBILE_QUERY = "(max-width: 767.98px)";
const subscribeMobile = (cb: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
/** true - вузький екран (<md): планер показує смугу днів і список вибраного дня. Без matchMedia (SSR, jsdom) - десктопний вигляд. */
const useIsMobile = () =>
  useSyncExternalStore(subscribeMobile, () => (typeof window.matchMedia === "function" ? window.matchMedia(MOBILE_QUERY).matches : false), () => false);

export function WeekPlanner({ location = null }: { location?: LocationId | null }) {
  const { user } = useAuth();
  const t = useT("overview");
  const fmt = useFormat();
  const [openId, setOpenId] = useState<string | null>(null);
  const [offset, setOffsetState] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const mobile = useIsMobile();
  const setOffset = (next: (o: number) => number) => {
    setOffsetState(next);
    setPicked(null);
  };
  const locations = useLocations();
  const own = seesOnlyOwnCalendar(user);
  const staff = useStaff(!own);
  const services = useServices();
  const saved = savedColorMap(useServiceCategories().data);
  const ids = own ? (user.specialistId ? [user.specialistId] : []) : (staff.data ?? []).filter((m) => m.isActive && worksAt(m, location)).map((m) => m.id);
  const weeks = useWeekOverview(ids, location, offset);
  if (ids.length === 0) return null;
  const loaded = weeks.flatMap((q) => (q.data ? [q.data] : []));
  const pending = weeks.some((q) => q.isPending);
  if (loaded.length === 0 && !pending) return null; // усі запити впали: планер не показуємо, решта «Огляду» працює
  const names = Object.fromEntries((staff.data ?? []).map((m) => [m.id, m.name]));
  const plan = aggregateWeek(loaded, names);
  const openItem = openId ? plan.byDay.flat().find((a) => a.id === openId) : undefined;
  const today = todayIso();
  const todayIdx = plan.weekStart === "" ? -1 : plan.byDay.findIndex((_, i) => addDays(plan.weekStart, i) === today);
  const selected = picked ?? (todayIdx >= 0 ? todayIdx : 0);
  const categoryOf = new Map((services.data ?? []).map((s) => [s.id, s.category]));
  // Легенда - категорії, що справді є на тижні.
  const categories = [...new Set(plan.byDay.flat().flatMap((a) => categoryOf.get(a.serviceId) ?? []))].sort((a, b) => fmt.collator().compare(a, b));
  // Підписи тижня формує клієнт мовою інтерфейсу з `weekStart`.
  const days = plan.weekStart ? fmt.weekDayLabels(plan.weekStart) : [];
  const weekLabel = plan.weekStart ? t("planner.week", { range: fmt.weekRange(plan.weekStart) }) : "";
  const inactive = { disabled: true, "aria-disabled": true, title: t("planner.unavailable") } as const;
  return (
    <OverviewCard className="flex flex-col gap-4">
      <div className="flex flex-col justify-between gap-3 pb-2 md:flex-row md:items-center md:gap-4">
        <div className="flex flex-col items-start gap-2 md:flex-row md:flex-wrap md:items-center md:gap-4">
          <div className="flex flex-wrap items-center gap-1">
            <SecondaryButton aria-label={t("planner.prev")} onClick={() => setOffset((o) => o - 1)}>
              <Icon name="chevron-left" size={18} />
            </SecondaryButton>
            <SecondaryButton disabled={offset === 0} onClick={() => setOffset(() => 0)}>{t("planner.today")}</SecondaryButton>
            <SecondaryButton aria-label={t("planner.next")} onClick={() => setOffset((o) => o + 1)}>
              <Icon name="chevron-right" size={18} />
            </SecondaryButton>
          </div>
          <h2 className="t-hl-sm text-(--ink)" aria-live="polite">{weekLabel}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {categories.length > 0 ? (
            <ul className="t-label-sm hidden flex-wrap items-center gap-x-4 gap-y-1 text-(--outline) xl:flex" aria-label={t("planner.categories")}>
              {categories.map((c) => (
                <li key={c} className="flex items-center gap-1.5">
                  <span aria-hidden="true" data-category-dot={c} className={`size-2.5 rounded-full ${categoryColorWith(c, saved)}`} />
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex w-full rounded-lg bg-(--surface-container) p-0.5 md:w-auto" role="group" aria-label={t("planner.view")}>
            <button type="button" className="t-label-md rounded-md px-4 py-1 text-(--outline) disabled:cursor-not-allowed max-md:min-h-11 max-md:flex-1" {...inactive}>
              {t("planner.day")}
            </button>
            <button type="button" aria-pressed="true" className={`t-label-md rounded-md bg-white px-4 py-1 text-(--ink) max-md:min-h-11 max-md:flex-1 ${SHADOW_SM}`}>
              {t("planner.weekView")}
            </button>
            <button type="button" className="t-label-md rounded-md px-4 py-1 text-(--outline) disabled:cursor-not-allowed" {...inactive}>
              {t("planner.month")}
            </button>
          </div>
        </div>
      </div>
      {pending && loaded.length === 0 ? (
        <p role="status" className="t-body-md text-(--outline)">
          {t("planner.loading")}
        </p>
      ) : mobile ? (
        <MobileDays plan={plan} days={days} selected={selected} onSelect={setPicked} todayIdx={todayIdx} categoryOf={categoryOf} saved={saved} onOpen={setOpenId} />
      ) : (
        <div className="overflow-x-auto pt-1" role="region" aria-label={t("planner.region")} tabIndex={0}>
          <ol className="grid min-w-[760px] grid-cols-7 gap-2">
            {plan.byDay.map((list, i) => {
              const isToday = plan.weekStart !== "" && addDays(plan.weekStart, i) === today;
              const [weekday, dayNum] = (days[i] ?? "").split(" ");
              const closed = list.length === 0 && Boolean(plan.closed[i]);
              return (
                <li key={i} className={`relative flex flex-col gap-2 rounded-lg p-2 ${isToday ? "bg-(--accent)/5" : "bg-(--surface-low)/60"}`}>
                  <div className="flex items-center justify-between pb-1">
                    <span className={`t-label-sm tracking-wider uppercase ${isToday ? "font-bold text-(--accent)" : "text-(--outline)"}`}>{isToday ? t("planner.today") : weekday}</span>
                    <span className={`t-title-md ${isToday ? "rounded-full bg-(--primary-container) px-2 py-0.5 text-(--on-primary-container)" : "text-(--on-surface-variant)"}`}>{dayNum}</span>
                  </div>
                  {closed ? (
                    <div className="flex h-28 flex-col items-center justify-center p-1 text-center text-(--outline)">
                      <Icon name="bed" size={20} className="mb-1" />
                      <span className="t-label-sm">{t("planner.closed")}</span>
                    </div>
                  ) : list.length > 0 ? (
                    <ul className="flex flex-col gap-1">
                      {list.map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => setOpenId(a.id)}
                            className={`relative block w-full overflow-hidden rounded-[4px] bg-white p-1 pl-2 text-left motion-safe:transition-shadow hover:shadow ${SHADOW_SM}`}
                          >
                            <span aria-hidden="true" className={`absolute top-0 bottom-0 left-0 w-1 ${categoryColorWith(categoryOf.get(a.serviceId), saved)}`} />
                            <span className="t-label-sm block truncate font-semibold text-(--ink)">{a.serviceName}</span>
                            <span className={`block truncate text-[11px] leading-[18px] ${isToday ? "font-medium text-(--accent)" : "text-(--outline)"}`}>
                              {a.time}
                              {a.specialistName ? ` · ${shortName(a.specialistName)}` : ""}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {openItem ? (
        <AppointmentModal item={openItem} category={categoryOf.get(openItem.serviceId)} saved={saved} locationName={(locations.data ?? []).find((l) => l.id === openItem.locationId)?.name ?? ""} onClose={() => setOpenId(null)} />
      ) : null}
    </OverviewCard>
  );
}
