import { describe, expect, it } from "vitest";
import type { Appointment, CalendarWeek } from "../../types";
import { aggregateWeek } from "./week-planner";

const appt = (id: string, specialistId: string, startsAt: string, over: Partial<Appointment> = {}) =>
  ({ id, specialistId, startsAt, clientName: `К${id}`, serviceName: `П${id}`, kind: "visit", ...over }) as Appointment;
const week = (appointments: Appointment[]) =>
  ({ weekStart: "2026-10-12", weekLabel: "12–18 жовтня", days: ["Пн 12", "Вт 13", "Ср 14", "Чт 15", "Пт 16", "Сб 17", "Нд 18"], masters: [], appointments }) as unknown as CalendarWeek;

describe("aggregateWeek", () => {
  it("групує записи кількох майстрів по днях за часом, без перерв і дублів", () => {
    const w1 = week([appt("1", "s1", "2026-10-12T11:00"), appt("2", "s1", "2026-10-14T09:00"), appt("b", "s1", "2026-10-12T13:00", { kind: "break" })]);
    const w2 = week([appt("3", "s2", "2026-10-12T09:30"), appt("2", "s2", "2026-10-14T09:00")]);
    const r = aggregateWeek([w1, w2], { s1: "Марко", s2: "Арія" });
    expect(r.byDay[0].map((a) => a.id)).toEqual(["3", "1"]);
    expect(r.byDay[0][0]).toMatchObject({ time: "09:30", specialistName: "Арія" });
    expect(r.byDay[2].map((a) => a.id)).toEqual(["2"]);
    expect(r.byDay.flat()).toHaveLength(3);
    expect(r.weekLabel).toBe("12–18 жовтня");
  });

  it("без тижнів повертає 7 порожніх днів", () => {
    const r = aggregateWeek([]);
    expect(r.byDay).toHaveLength(7);
    expect(r.byDay.flat()).toHaveLength(0);
  });
});
