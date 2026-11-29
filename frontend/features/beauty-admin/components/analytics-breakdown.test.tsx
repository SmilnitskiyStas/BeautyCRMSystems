import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkAnalytics, NetworkBreakdown, NetworkSeries } from "../types";

const getLocations = vi.fn();
const getNetworkAnalytics = vi.fn<(q: unknown) => Promise<NetworkAnalytics>>();
const getNetworkSeries = vi.fn<(q: unknown) => Promise<NetworkSeries>>();
const getNetworkBreakdown = vi.fn<(q: unknown) => Promise<NetworkBreakdown>>();
vi.mock("../api", () => ({
  beautyApi: {
    getLocations: () => getLocations(),
    getNetworkAnalytics: (q: unknown) => getNetworkAnalytics(q),
    getNetworkSeries: (q: unknown) => getNetworkSeries(q),
    getNetworkBreakdown: (q: unknown) => getNetworkBreakdown(q),
    getLocationsAnalytics: async () => [],
    getServiceCategories: async () => [{ name: "Нігті", color: "blue" }],
  },
}));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => ({ user: { id: "u", email: "e", fullName: "n", role: "owner" } }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

import { AnalyticsScreen } from "./analytics-screen";

const T = "2026-10-24";
const totals = { appointments: 10, completed: 8, cancelled: 2, noShow: 0, revenue: 12000, averageCheck: 1500, cancellationRate: 0.2, newClients: 3 };
const net = (over: Partial<NetworkAnalytics["totals"]> = {}): NetworkAnalytics => ({ fromDate: "2026-09-25", toDate: T, timezone: "Europe/Kyiv", totals: { ...totals, ...over }, previous: null });
const series = (): NetworkSeries => ({
  fromDate: "2026-10-23",
  toDate: T,
  timezone: "Europe/Kyiv",
  granularity: "day",
  points: [
    { from: "2026-10-23", to: "2026-10-23", appointments: 4, completed: 2, cancelled: 0, noShow: 0, revenue: 4000 },
    { from: "2026-10-24", to: "2026-10-24", appointments: 6, completed: 6, cancelled: 0, noShow: 0, revenue: 9000 },
  ],
});
const breakdown = (over: Partial<NetworkBreakdown> = {}): NetworkBreakdown => ({
  fromDate: "2026-09-25",
  toDate: T,
  timezone: "Europe/Kyiv",
  discountTotal: 1200,
  newClients: 3,
  returningClients: 9,
  categories: [
    { category: "Нігті", completed: 5, revenue: 9000 },
    { category: null, completed: 3, revenue: 3000 },
  ],
  specialists: [
    { specialistId: "s2", name: "Анна Коваль", isActive: true, topCategory: "Нігті", appointments: 3, completed: 3, cancelled: 0, noShow: 0, revenue: 3000, rebookRate: null, load: null },
    { specialistId: "s1", name: "Марина Лис", isActive: true, topCategory: "Нігті", appointments: 7, completed: 5, cancelled: 2, noShow: 0, revenue: 9000, rebookRate: 0.4, load: 0.5 },
  ],
  sources: [
    { source: "admin", appointments: 6, revenue: 7000 },
    { source: "online", appointments: 2, revenue: 2000 },
    { source: "telegram", appointments: 2, revenue: 3000 },
    { source: "instagram", appointments: 0, revenue: 0 },
  ],
  payments: [
    { method: "card", completed: 6, revenue: 9000 },
    { method: "cash", completed: 2, revenue: 3000 },
  ],
  previous: null,
  ...over,
});

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AnalyticsScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-24T09:00:00Z") });
  window.history.replaceState(null, "", "/beauty/analytics");
  getLocations.mockReset().mockResolvedValue([{ id: "11111111-aaaa", name: "Центр", timezone: "Europe/Kyiv" }]);
  getNetworkAnalytics.mockReset().mockImplementation(async () => net());
  getNetworkSeries.mockReset().mockImplementation(async () => series());
  getNetworkBreakdown.mockReset().mockImplementation(async () => breakdown());
});
afterEach(() => vi.useRealTimers());

describe("«Аналітика»: розрізи (breakdown)", () => {
  it("KPI: виручка, середній чек, завершені (з часткою) і клієнти нові/постійні", async () => {
    renderScreen();
    const kpis = await screen.findByTestId("hero-kpis");
    await vi.waitFor(() => expect(within(kpis).getByText("Клієнти")).toBeInTheDocument());
    expect(within(kpis).getByText("12 000 ₴")).toBeInTheDocument();
    expect(within(kpis).getByText("1 500 ₴")).toBeInTheDocument();
    expect(within(kpis).getByText("нових 3 · постійних 9")).toBeInTheDocument();
    expect(within(kpis).getByRole("img", { name: "завершені: 80%" })).toBeInTheDocument();
    expect(getNetworkBreakdown).toHaveBeenCalledWith({ from: "2026-09-25", to: T, compare: false });
  });

  it("категорії: збережений колір має пріоритет, null = «Без категорії» нейтральна, частки у %", async () => {
    renderScreen();
    const list = await screen.findByRole("list", { name: "Виручка за категоріями" });
    const nails = within(list).getByText("Нігті").closest("li")!;
    expect(nails).toHaveTextContent("75%");
    await vi.waitFor(() => expect(nails.querySelector("span.rounded-full")!.className).toContain("bg-(--cat-blue)"));
    const none = within(list).getByText("Без категорії").closest("li")!;
    expect(none).toHaveTextContent("25%");
    expect(none.querySelector("span.rounded-full")!.className).toContain("bg-(--outline-variant)");
  });

  it("спеціалісти: сортування за виручкою, % повторних, завантаження null -> «—», «показано N із M»", async () => {
    renderScreen();
    const table = await screen.findByRole("table", { name: /Продуктивність спеціалістів/ });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Марина Лис");
    expect(rows[1]).toHaveTextContent("40% повторних");
    expect(rows[1]).toHaveTextContent("50%");
    expect(rows[2]).toHaveTextContent("Анна Коваль");
    expect(rows[2]).toHaveTextContent("—");
    expect(screen.getByText("Показано 2 із 2")).toBeInTheDocument();
  });

  it("джерела: донат з числами в підписі, нульові джерела не показуються, нових/постійних клієнтів", async () => {
    renderScreen();
    const donut = await screen.findByRole("img", { name: /Джерела записів, усього 10/ });
    expect(donut.getAttribute("aria-label")).toContain("Адмін 60% (6)");
    expect(donut.getAttribute("aria-label")).not.toContain("Instagram");
    const list = screen.getByRole("list", { name: "Джерела записів" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByTestId("client-split")).toHaveTextContent("3 нових / 9 постійних клієнтів");
  });

  it("фінжурнал: без полів costs немає плиток виплат/собівартості/чистого доходу; знижки з % від виручки; оплата", async () => {
    renderScreen();
    await screen.findByText("Фінансовий журнал");
    expect(document.querySelector('[data-tile="revenue"]')).toHaveTextContent("12 000 ₴");
    expect(document.querySelector('[data-tile="discounts"]')).toHaveTextContent("−1 200 ₴");
    expect(document.querySelector('[data-tile="discounts"]')).toHaveTextContent("10% від виручки");
    for (const id of ["payout", "cost", "net"]) expect(document.querySelector(`[data-tile="${id}"]`)).toBeNull();
    const pay = screen.getByTestId("payment-split");
    expect(pay).toHaveTextContent("Картка");
    expect(pay).toHaveTextContent("9 000 ₴ · 75%");
    expect(pay).toHaveTextContent("Готівка");
  });

  it("з правом costs: з'являються виплати, собівартість і чистий дохід (KPI = чистий дохід)", async () => {
    getNetworkAnalytics.mockImplementation(async () => net({ cost: 1000, masterPayout: 4000, netIncome: 7000, marginPercent: 58.3, withoutCost: 0, revenueWithoutCost: 0 }));
    renderScreen();
    await screen.findByText("Фінансовий журнал");
    expect(document.querySelector('[data-tile="payout"]')).toHaveTextContent("4 000 ₴");
    expect(document.querySelector('[data-tile="cost"]')).toHaveTextContent("1 000 ₴");
    expect(document.querySelector('[data-tile="net"]')).toHaveTextContent("7 000 ₴");
    expect(within(screen.getByTestId("hero-kpis")).getByText("Чистий дохід")).toBeInTheDocument();
  });

  it("графік: метрики «Записи» і «Середній чек» з точок series", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderScreen();
    await user.click(await screen.findByRole("radio", { name: "Записи" }));
    expect(screen.getByRole("heading", { name: /Динаміка записів по днях/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /24 жовт\.?: виручка 9 000 ₴, записів 6\. Відкрити деталі/ })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Середній чек" }));
    // 4000/2 і 9000/6
    expect(screen.getByRole("button", { name: /23 жовт\.?: .*середній чек 2 000 ₴/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /24 жовт\.?: .*середній чек 1 500 ₴/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Чистий дохід" })).toBeNull();
  });

  it("порівняння: пілюля «до попер. періоду» і дельта клієнтів", async () => {
    getNetworkAnalytics.mockImplementation(async (q) => ({ ...net(), previous: (q as { compare: boolean }).compare ? { ...totals, revenue: 10000, fromDate: "2026-08-26", toDate: "2026-09-24" } : null }));
    getNetworkBreakdown.mockImplementation(async (q) => breakdown({ previous: (q as { compare: boolean }).compare ? { discountTotal: 0, newClients: 2, returningClients: 8 } : null }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderScreen();
    await user.click(await screen.findByRole("switch", { name: "Порівняти з попереднім періодом" }));
    expect(await screen.findByTestId("compare-pill")).toHaveTextContent("+20% до попер. періоду");
    expect(await within(screen.getByTestId("hero-kpis")).findByText("▲ +20% (+2)")).toBeInTheDocument();
  });

  it("порожній період: повідомлення замість блоків, фінжурнал без оплати", async () => {
    getNetworkAnalytics.mockImplementation(async () => net({ appointments: 0, completed: 0, cancelled: 0, revenue: 0, averageCheck: 0, cancellationRate: 0, newClients: 0 }));
    getNetworkSeries.mockImplementation(async () => ({ ...series(), points: [] }));
    getNetworkBreakdown.mockImplementation(async () =>
      breakdown({ discountTotal: 0, newClients: 0, returningClients: 0, categories: [], specialists: [], sources: [], payments: [{ method: "card", completed: 0, revenue: 0 }, { method: "cash", completed: 0, revenue: 0 }] }),
    );
    renderScreen();
    expect(await screen.findByText("Завершених послуг за цей період немає.")).toBeInTheDocument();
    expect(screen.getByText("За цей період даних немає.")).toBeInTheDocument();
    expect(screen.getByText("За цей період записів немає.")).toBeInTheDocument();
    expect(screen.getByText("За цей період немає записів і доступних годин.")).toBeInTheDocument();
    expect(screen.queryByTestId("payment-split")).toBeNull();
  });

  it("помилка breakdown: одне повідомлення з повтором, KPI і графік працюють", async () => {
    getNetworkBreakdown.mockRejectedValue(new Error("boom"));
    renderScreen();
    expect(await screen.findByText(/Не вдалося завантажити розрізи/)).toBeInTheDocument();
    expect(screen.getByText("Нові клієнти")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /Динаміка виручки по днях/ })).toBeInTheDocument();
    expect(screen.queryByText("Фінансовий журнал")).toBeNull();
  });

  it("експорт CSV містить розрізи", async () => {
    const create = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderScreen();
    await screen.findByText("Фінансовий журнал");
    await user.click(screen.getByRole("button", { name: "Експорт CSV" }));
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    const text = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsText(blob);
    });
    expect(text).toContain("Категорія: Нігті");
    expect(text).toContain("Спеціаліст: Марина Лис");
    expect(text).toContain("Джерело: Telegram");
    expect(text).toContain("Оплата: Картка");
    click.mockRestore();
  });
});
