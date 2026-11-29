import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  api: {} as Record<string, (...a: unknown[]) => unknown>,
  auth: { user: { id: "u", email: "e", fullName: "Геновева", role: "owner", specialistId: null } },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/beauty", useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => h.auth }));
vi.mock("../../api", () => ({ beautyApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => h.api[k](...a) }) }));

import { WeekPlanner } from "./week-planner";

const appt = (id: string, serviceName: string, startsAt: string) => ({ id, locationId: "l1", specialistId: "s1", serviceId: "sv", clientId: "c1", clientName: "Олена", serviceName, startsAt, durationMinutes: 60, status: "confirmed", kind: "visit" });
const week = {
  specialistId: "s1",
  weekStart: "2026-10-12",
  weekLabel: "12–18 жовтня",
  days: ["Пн 12", "Вт 13", "Ср 14", "Чт 15", "Пт 16", "Сб 17", "Нд 18"],
  closedDays: [false, false, false, false, false, false, true],
  masters: [{ id: "s1", name: "Марко Ванс" }],
  appointments: [appt("a1", "Балаяж", "2026-10-12T10:00"), appt("a2", "Манікюр", "2026-10-14T11:00")],
};

describe("WeekPlanner: мобільний вигляд", () => {
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    h.api = {
      getStaff: async () => [{ id: "s1", name: "Марко Ванс", isActive: true, locations: [] }],
      getServices: async () => [],
      getLocations: async () => [{ id: "l1", name: "Центр" }],
      getCalendarWeek: async () => week,
    };
  });
  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("показує записи вибраного дня; за замовчуванням понеділок, перемикання дня міняє список", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WeekPlanner />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("button", { name: /Балаяж/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Манікюр/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Пн 12" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Ср 14" }));
    expect(screen.getByRole("button", { name: "Ср 14" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Манікюр/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Балаяж/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Вт 13" }));
    expect(screen.getByText("Записів немає")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Нд 18" }));
    expect(screen.getByText("Студія зачинена")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ср 14" }));
    await user.click(screen.getByRole("button", { name: /Манікюр/ }));
    expect(await screen.findByRole("dialog", { name: "Манікюр" })).toBeInTheDocument();
  });
});
