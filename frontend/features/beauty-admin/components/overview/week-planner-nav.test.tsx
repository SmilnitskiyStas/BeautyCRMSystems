import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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

const mk = (weekStart: string, weekLabel: string, service: string, day: string) => ({
  specialistId: "s1",
  weekStart,
  weekLabel,
  days: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"].map((d, i) => `${d} ${i + 1}`),
  closedDays: [],
  masters: [{ id: "s1", name: "Марко Ванс" }],
  appointments: [{ id: `a-${service}`, locationId: "l1", specialistId: "s1", serviceId: "sv", clientId: "c1", clientName: "Олена", serviceName: service, startsAt: `${day}T10:00`, durationMinutes: 60, status: "confirmed", kind: "visit" }],
});
const weeks: Record<number, ReturnType<typeof mk>> = {
  [-1]: mk("2026-10-05", "5–11 жовтня", "Минула послуга", "2026-10-05"),
  0: mk("2026-10-12", "12–18 жовтня", "Поточна послуга", "2026-10-12"),
  1: mk("2026-10-19", "19–25 жовтня", "Наступна послуга", "2026-10-19"),
};

describe("WeekPlanner: навігація тижнями", () => {
  const getCalendarWeek = vi.fn(async (_id: unknown, _c: unknown, _l: unknown, off: unknown) => weeks[(off as number) ?? 0]);
  beforeEach(() => {
    getCalendarWeek.mockClear();
    h.api = {
      getStaff: async () => [{ id: "s1", name: "Марко Ванс", isActive: true, locations: [] }],
      getServices: async () => [],
      getLocations: async () => [{ id: "l1", name: "Центр" }],
      getCalendarWeek: (...a: unknown[]) => getCalendarWeek(a[0], a[1], a[2], a[3]),
    };
  });

  it("попередній/наступний/сьогодні змінюють тиждень і передають weekOffset", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WeekPlanner />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "12–18 жовтня" })).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Сьогодні" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Попередній тиждень" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Наступний тиждень" }));
    expect(await screen.findByRole("heading", { name: "19–25 жовтня" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Наступна послуга/ })).toBeInTheDocument();
    expect(getCalendarWeek).toHaveBeenLastCalledWith("s1", false, undefined, 1);
    expect(screen.getByRole("button", { name: "Сьогодні" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Сьогодні" }));
    expect(await screen.findByRole("heading", { name: "12–18 жовтня" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Сьогодні" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Попередній тиждень" }));
    expect(await screen.findByRole("button", { name: /Минула послуга/ })).toBeInTheDocument();
    expect(getCalendarWeek).toHaveBeenLastCalledWith("s1", false, undefined, -1);
    await user.click(screen.getByRole("button", { name: "Наступний тиждень" }));
    expect(await screen.findByRole("heading", { name: "12–18 жовтня" })).toBeInTheDocument();
  });
});
