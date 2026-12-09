import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

const auth = { user: { id: "u", email: "e", fullName: "n", role: "owner", specialistId: null } };
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("../api", () => ({
  beautyApi: {
    getCalendarWeek: () =>
      Promise.resolve({
        weekStart: "2026-10-05", specialistId: "m",
        masters: [{ id: "m", name: "Anna", locationName: "Centrum", isActive: true, toMoveCount: 0 }],
        appointments: [
          { id: "a1", locationId: "c", specialistId: "m", serviceId: "s", clientId: "oc", clientName: "Ola K.", serviceName: "Manicure", startsAt: "2026-10-06T10:00", durationMinutes: 90, status: "confirmed", source: "admin", kind: "visit", priceFinal: 700, promotionId: null },
        ],
      }),
    getAbsences: () => Promise.resolve([]),
    getLocations: () => Promise.resolve([]),
    getServiceCosts: () => Promise.resolve([{ serviceId: "s", serviceName: "Manicure", network: { costAmount: 100, masterPercent: 40 }, locations: [] }]),
    getPriceList: () => Promise.resolve([{ serviceId: "s", name: "Manicure", durationMinutes: 90, price: 200 }]),
  },
}));

import { CalendarScreen } from "./calendar-screen";
import { ServicesScreen } from "./services-screen";

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });
const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;

describe("pl smoke: календар і послуги", () => {
  it("календар з деталями запису без кирилиці", async () => {
    renderPl(<CalendarScreen />);
    await userEvent.setup().click(await screen.findByRole("button", { name: /Ola K\./ }));
    expect(screen.getByRole("button", { name: "Odwołaj wizytę" })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("список послуг без кирилиці, суми в zł", async () => {
    renderPl(<ServicesScreen />);
    expect(await screen.findByText("100 zł · dla specjalisty 40%")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });
});
