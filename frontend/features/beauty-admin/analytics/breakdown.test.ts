import { describe, expect, it } from "vitest";
import { categoryRows, chartGeometry, donutSegments, metricValue, paymentRows, sourceRows } from "./breakdown";
import type { NetworkBreakdown, SeriesPoint } from "../types";

const bd = (over: Partial<NetworkBreakdown>): NetworkBreakdown => ({
  fromDate: "2026-10-01", toDate: "2026-10-02", timezone: "UTC", discountTotal: 0, newClients: 0, returningClients: 0,
  categories: [], specialists: [], sources: [], payments: [], previous: null, ...over,
});

describe("breakdown helpers", () => {
  it("категорії: за виручкою, null -> «Без категорії», частки", () => {
    const rows = categoryRows(bd({ categories: [{ category: null, completed: 1, revenue: 100 }, { category: "Нігті", completed: 3, revenue: 300 }] }));
    expect(rows.map((r) => r.label)).toEqual(["Нігті", "Без категорії"]);
    expect(rows[0].share).toBe(0.75);
    expect(categoryRows(bd({}))).toEqual([]);
  });

  it("джерела: нульові відкидаються; донат-сегменти йдуть послідовно по колу 100", () => {
    const rows = sourceRows(bd({ sources: [{ source: "admin", appointments: 1, revenue: 0 }, { source: "online", appointments: 3, revenue: 0 }, { source: "telegram", appointments: 0, revenue: 0 }] }));
    expect(rows.map((r) => r.source)).toEqual(["online", "admin"]);
    expect(donutSegments(rows).map((s) => [s.dash, Math.abs(s.offset)])).toEqual([[75, 0], [25, 75]]);
  });

  it("оплата: без завершених порожньо; інакше частки від виручки", () => {
    expect(paymentRows(bd({ payments: [{ method: "card", completed: 0, revenue: 0 }, { method: "cash", completed: 0, revenue: 0 }] }))).toEqual([]);
    const rows = paymentRows(bd({ payments: [{ method: "card", completed: 1, revenue: 300 }, { method: "cash", completed: 1, revenue: 100 }] }));
    expect(rows.map((r) => r.share)).toEqual([0.75, 0.25]);
  });

  it("метрики точки й геометрія: середній чек = виручка/завершені, від'ємне значення нижче нуля", () => {
    const p = { from: "a", to: "a", appointments: 4, completed: 2, cancelled: 0, noShow: 0, revenue: 1000, netIncome: -50 } as SeriesPoint;
    expect(metricValue(p, "avg")).toBe(500);
    expect(metricValue({ ...p, completed: 0 }, "avg")).toBe(0);
    const g = chartGeometry([100, -50]);
    expect(g.points[1].y).toBeGreaterThan(g.zeroY);
    expect(g.points[0].y).toBeLessThan(g.zeroY);
    expect(chartGeometry([]).area).toBe("");
  });
});
