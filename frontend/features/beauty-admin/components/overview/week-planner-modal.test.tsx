import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  api: {} as Record<string, (...a: unknown[]) => unknown>,
  auth: { user: { id: "u", email: "e", fullName: "Геновева", role: "owner", specialistId: null } },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/beauty", useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => h.auth }));
vi.mock("../../api", () => ({ beautyApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => h.api[k](...a) }) }));

import { WeekPlanner } from "./week-planner";

const week = {
  specialistId: "s1",
  weekStart: "2026-10-12",
  weekLabel: "12–18 жовтня",
  days: ["Пн 12", "Вт 13", "Ср 14", "Чт 15", "Пт 16", "Сб 17", "Нд 18"],
  closedDays: [],
  masters: [{ id: "s1", name: "Марко Ванс" }],
  appointments: [
    { id: "a1", locationId: "l1", specialistId: "s1", serviceId: "sv1", clientId: "c1", clientName: "Олена Ростова", serviceName: "Балаяж", startsAt: "2026-10-12T10:00", durationMinutes: 90, status: "confirmed", kind: "visit", priceFinal: 2500 },
  ],
};

describe("WeekPlanner: модалка запису", () => {
  beforeEach(() => {
    h.api = {
      getStaff: async () => [{ id: "s1", name: "Марко Ванс", isActive: true }],
      getServices: async () => [],
      getLocations: async () => [{ id: "l1", name: "Центр" }],
      getCalendarWeek: async () => week,
    };
  });

  it("клік по картці відкриває діалог із даними й посиланням на календар, Esc закриває", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WeekPlanner />
      </QueryClientProvider>,
    );
    const card = await screen.findByRole("button", { name: /Балаяж/ });
    await user.click(card);
    const dialog = await screen.findByRole("dialog", { name: "Балаяж" });
    expect(within(dialog).getByText("Олена Ростова")).toBeInTheDocument();
    expect(within(dialog).getByText("Марко Ванс")).toBeInTheDocument();
    expect(within(dialog).getByText("Центр")).toBeInTheDocument();
    expect(within(dialog).getByText("Підтверджено")).toBeInTheDocument();
    expect(within(dialog).getByText(/10:00 – 11:30/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Перейти до календаря" })).toHaveAttribute("href", "/beauty/calendar?specialist=s1");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(card).toHaveFocus();
  });
});
