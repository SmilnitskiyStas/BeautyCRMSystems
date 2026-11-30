import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarWeek, Overview } from "../types";

const h = vi.hoisted(() => ({
  api: {} as Record<string, (...a: unknown[]) => unknown>,
  auth: { user: { id: "u", email: "e", fullName: "Геновева", role: "owner", specialistId: null } },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/beauty", useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => h.auth }));
vi.mock("../api", () => ({ beautyApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => h.api[k](...a) }) }));

import { OverviewScreen } from "./overview-screen";

const row = { id: "a1", time: "10:00", clientId: "c1", clientName: "Олена Ростова", serviceName: "Балаяж", specialistId: "s1", specialistName: "Марко Ванс", locationId: "l1", locationName: "Центр", status: "confirmed" as const };
const overview = (over: Partial<Overview> = {}): Overview => ({
  dateLabel: "п'ятниця, 17 жовтня",
  kpis: [{ label: "Записів сьогодні", value: "12", note: "+2 до вчора" }],
  rows: [row],
  clients: [{ id: "c1", name: "Олена Ростова", meta: "x", tag: "vip" }],
  ...over,
});

function setup(getOverview: () => Promise<Overview>, extra: Record<string, (...a: unknown[]) => unknown> = {}) {
  h.api = {
    getOverview,
    getLocations: async () => [],
    getStaff: async () => [],
    getServices: async () => [],
    getInventoryAlerts: async () => ({ items: [], hasMore: false, nextCursor: null }),
    ...extra,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <OverviewScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("OverviewScreen", () => {
  it("«Новий запис» веде на веб-запис за публічним кодом закладу, а без коду - на /book", async () => {
    setup(async () => overview(), { getLocations: async () => [{ id: "l1", name: "Центр" }, { id: "l2", name: "Поділ", publicCode: "ABCD2345" }] });
    const link = await screen.findByRole("link", { name: "Новий запис" });
    await waitFor(() => expect(link).toHaveAttribute("href", "/l/ABCD2345/book"));
  });

  it("«Новий запис» без коду закладу веде на /book", async () => {
    setup(async () => overview());
    expect(await screen.findByRole("link", { name: "Новий запис" })).toHaveAttribute("href", "/book");
  });

  it("показує KPI та чергу записів із міткою VIP і статусом", async () => {
    setup(async () => overview());
    expect(await screen.findByText("Записів сьогодні")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Черга записів на сьогодні" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Олена Ростова" })).toHaveAttribute("href", "/beauty/clients/c1");
    expect(screen.getByText("VIP")).toBeInTheDocument();
    expect(screen.getByText("Підтверджено")).toBeInTheDocument();
  });

  it("картка: ціна, статус під ціною, тривалість і кінець візиту", async () => {
    setup(async () => overview({ rows: [{ ...row, priceFinal: 2200, durationMinutes: 90 }] }));
    const price = await screen.findByText("2 200 ₴");
    expect(price.nextElementSibling).toHaveTextContent("Підтверджено");
    expect(screen.getByText("Тривалість: 90 хв")).toBeInTheDocument();
    expect(screen.getByText("до 11:30")).toBeInTheDocument();
  });

  it("картка без ціни й тривалості: лише статус", async () => {
    setup(async () => overview());
    expect(await screen.findByText("Підтверджено")).toBeInTheDocument();
    expect(screen.queryByText(/₴/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Тривалість/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^до /)).not.toBeInTheDocument();
  });

  it("запис у процесі: пілюля з крапкою біля імені", async () => {
    setup(async () => overview({ rows: [{ ...row, status: "in_progress" }] }));
    expect(await screen.findAllByText("У процесі")).toHaveLength(2);
  });

  it("смужка картки черги і планера - колір категорії послуги, легенда й модалка показують категорію", async () => {
    const stripeOf = (el: HTMLElement) => el.querySelector("span[aria-hidden].absolute")!;
    const link = { locationId: "l1", locationName: "Центр", workingHours: {} as never };
    const week = { weekStart: "2026-10-12", weekLabel: "12–18 жовтня", days: [], masters: [], specialistId: "s1", locations: [], appointments: [{ id: "w1", kind: "appointment", startsAt: "2026-10-14T10:00", serviceName: "Гель-лак", serviceId: "sv-n", specialistId: "s1", clientName: "К", clientId: null, locationId: "l1", durationMinutes: 30, status: "confirmed" }] } as unknown as CalendarWeek;
    setup(async () => overview({ rows: [{ ...row, serviceId: "sv-h", serviceCategory: "Волосся" }, { ...row, id: "a2", serviceId: "sv-n" }, { ...row, id: "a3" }] }), {
      getServices: async () => [{ id: "sv-h", name: "Балаяж", category: "Волосся", durationMinutes: 60 }, { id: "sv-n", name: "Гель-лак", category: "Нігті", durationMinutes: 30 }],
      getStaff: async () => [{ id: "s1", name: "Марко Ванс", phone: null, position: null, isActive: true, services: [], locations: [link] }],
      getCalendarWeek: async () => week,
    });
    const cards = await waitFor(() => {
      const items = screen.getAllByRole("link", { name: "Олена Ростова" }).map((l) => l.closest("li")!);
      expect(items).toHaveLength(3);
      expect(stripeOf(items[1]).className).toContain("--cat-nails"); // категорія з каталогу за serviceId
      return items;
    });
    expect(stripeOf(cards[0]).className).toContain("--cat-hair"); // з самого рядка
    expect(stripeOf(cards[2]).className).toContain("--outline-variant"); // категорії нема
    const card = (await screen.findAllByText("Гель-лак")).map((e) => e.closest("button")).find(Boolean)!;
    expect(stripeOf(card).className).toContain("--cat-nails");
    expect(document.querySelector("[data-category-dot='Нігті']")!.className).toContain("--cat-nails");
    fireEvent.click(card);
    expect(within(await screen.findByRole("dialog")).getByText("Нігті")).toBeInTheDocument();
  });

  it("збережений колір категорії застосовується в черзі, планері й легенді", async () => {
    const stripeOf = (el: HTMLElement) => el.querySelector("span[aria-hidden].absolute")!;
    const link = { locationId: "l1", locationName: "Центр", workingHours: {} as never };
    const week = { weekStart: "2026-10-12", weekLabel: "12–18 жовтня", days: [], masters: [], specialistId: "s1", locations: [], appointments: [{ id: "w1", kind: "appointment", startsAt: "2026-10-14T10:00", serviceName: "Гель-лак", serviceId: "sv-n", specialistId: "s1", clientName: "К", clientId: null, locationId: "l1", durationMinutes: 30, status: "confirmed" }] } as unknown as CalendarWeek;
    setup(async () => overview({ rows: [{ ...row, serviceId: "sv-n", serviceCategory: "Нігті" }] }), {
      getServices: async () => [{ id: "sv-n", name: "Гель-лак", category: "Нігті", durationMinutes: 30 }],
      getStaff: async () => [{ id: "s1", name: "Марко Ванс", phone: null, position: null, isActive: true, services: [], locations: [link] }],
      getCalendarWeek: async () => week,
      getServiceCategories: async () => [{ name: "нігті", color: "olive" }],
    });
    await waitFor(() => expect(stripeOf(screen.getByRole("link", { name: "Олена Ростова" }).closest("li")!).className).toContain("--cat-olive"));
    const card = (await screen.findAllByText("Гель-лак")).map((e) => e.closest("button")).find(Boolean)!;
    expect(stripeOf(card).className).toContain("--cat-olive");
    expect(document.querySelector("[data-category-dot='Нігті']")!.className).toContain("--cat-olive");
  });

  it("порожня черга: повідомлення", async () => {
    setup(async () => overview({ rows: [] }));
    expect(await screen.findByText("У цьому закладі сьогодні записів немає.")).toBeInTheDocument();
  });

  it("зміна закладу змінює майстрів і записи у планері, «Спеціалістах» і запит сповіщень", async () => {
    const link = (locationId: string) => ({ locationId, locationName: locationId, workingHours: {} as never });
    const staff = [
      { id: "s1", name: "Марко Ванс", phone: null, position: null, isActive: true, services: [], locations: [link("l1")] },
      { id: "s2", name: "Анна Крей", phone: null, position: null, isActive: true, services: [], locations: [link("l2")] },
    ];
    const week = (id: string): CalendarWeek =>
      ({ weekStart: "2026-10-12", weekLabel: "12–18 жовтня", days: [], masters: [], specialistId: id, locations: [], appointments: [{ id: `ap-${id}`, kind: "appointment", startsAt: "2026-10-14T10:00", serviceName: `Послуга ${id}`, serviceId: "x", specialistId: id, clientName: "К", clientId: null, locationId: "l", durationMinutes: 30, status: "confirmed" }] }) as unknown as CalendarWeek;
    const getWeek = vi.fn(async (id: unknown) => week(id as string));
    const getAlerts = vi.fn(async (q: unknown) => ({ items: [] as never[], hasMore: false, nextCursor: null as string | null, q }));
    const getOverview = vi.fn(async (loc: unknown) => overview({ rows: loc === "l2" ? [{ ...row, id: "a2", specialistId: "s2", specialistName: "Анна Крей", locationId: "l2" }, { ...row, id: "a3", specialistId: "s2", locationId: "l2" }] : [row] }));
    setup(getOverview as never, {
      getLocations: async () => [{ id: "l1", name: "Центр" }, { id: "l2", name: "Поділ" }],
      getStaff: async () => staff,
      getCalendarWeek: getWeek,
      getInventoryAlerts: getAlerts,
    });
    expect(await screen.findByText("Послуга s1")).toBeInTheDocument();
    expect(screen.getByText("Послуга s2")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Поділ" }));
    await waitFor(() => expect(screen.queryByText("Послуга s1")).not.toBeInTheDocument());
    expect(screen.getByText("Послуга s2")).toBeInTheDocument();
    expect(getWeek).toHaveBeenCalledWith("s2", false, "l2", 0);
    expect(getAlerts).toHaveBeenCalledWith(expect.objectContaining({ locationId: "l2" }));
    const duty = within(screen.getByRole("heading", { name: "Спеціалісти на зміні" }).closest("div")!.parentElement!);
    expect(duty.queryByText("Марко Ванс")).not.toBeInTheDocument();
    expect(await duty.findByText("Анна Крей")).toBeInTheDocument();
    expect(duty.getByText("2 записи")).toBeInTheDocument();
  });

  it("помилка: alert і кнопка повтору", async () => {
    setup(async () => {
      throw new Error("boom");
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Не вдалося завантажити дані.");
    expect(screen.getByRole("button", { name: "Спробувати ще раз" })).toBeInTheDocument();
  });
});
