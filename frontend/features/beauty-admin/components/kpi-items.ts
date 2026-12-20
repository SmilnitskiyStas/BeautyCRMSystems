import { useFormat, useT } from "@/lib/i18n";
import type { OverviewKpi } from "../types";

export interface KpiItem {
  label: string;
  value: string;
  note: string;
}

/** Підписи й формат показників «Огляду» та профілю клієнта мовою інтерфейсу. */
export function useKpiItems(): (kpis: OverviewKpi[]) => KpiItem[] {
  const t = useT("overview");
  const tc = useT("clients");
  const fmt = useFormat();
  return (kpis) =>
    kpis.map((k) => {
      switch (k.id) {
        case "appointments":
          return { label: t("kpi.appointments"), value: String(k.value), note: t("kpi.appointmentsNote", { count: k.completed }) };
        case "revenue":
          return { label: t("kpi.revenue"), value: fmt.money(k.value), note: t("kpi.revenueNote") };
        case "newClients":
          return { label: t("kpi.newClients"), value: String(k.value), note: t("kpi.newClientsNote") };
        case "freeSlots":
          return { label: t("kpi.freeSlots"), value: String(k.value), note: t("kpi.freeSlotsNote") };
        case "visits":
          return { label: tc("kpi.visits"), value: String(k.value), note: k.cancelled === undefined ? tc("kpi.visitsNote") : tc("kpi.visitsCancelled", { count: k.cancelled }) };
        case "spent":
          return { label: tc("kpi.spent"), value: fmt.money(k.value), note: tc("kpi.spentNote") };
        case "averageCheck":
          return { label: tc("kpi.averageCheck"), value: fmt.money(k.value), note: tc("kpi.averageCheckNote") };
        case "lastVisit":
          return { label: tc("kpi.lastVisit"), value: k.date ? fmt.calendarDate(k.date, { day: "numeric", month: "long" }) : "—", note: k.place ?? "" };
      }
    });
}
