import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => ({ user: { id: "u", email: "e", fullName: "Anna", role: "owner" } }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/beauty", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
// Реальний HTTP-клієнт (у тестах за замовчуванням mock): мокається лише `fetch`.
vi.mock("../api", async () => ({ beautyApi: (await import("../api/http-client")).httpBeautyApi }));

import { ClientProfileScreen, ClientsListScreen } from "./clients-screens";
import { OverviewScreen } from "./overview-screen";

const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;
const TZ = "Europe/Warsaw";
const appt = (id: string, over: Record<string, unknown> = {}) => ({
  id, locationId: "L1", locationName: "Centrum", specialistId: "s1", specialistName: "Ewa", serviceId: "sv", serviceName: "Manicure",
  clientId: "c1", clientName: "Ola", startsAt: "2026-10-05T08:00:00+00:00", durationMinutes: 60, status: "completed", source: "admin",
  priceOriginal: 1200, priceFinal: 1000, promotionId: null, timezone: TZ, ...over,
});
const client = { id: "c1", fullName: "Ola", phone: null, email: null, visits: 2, lastVisitAt: "2026-10-05T08:00:00+00:00" };

const routes: [RegExp, unknown][] = [
  [/\/api\/session\/refresh/, { accessToken: "t", expiresInSeconds: 900, user: { id: "u", role: "owner", specialistId: null } }],
  [/\/overview/, { date: "2026-10-05", timezone: TZ, kpi: { appointmentsCount: 2, revenue: 1500, newClients: 1, freeSlots: 7 }, appointments: [appt("a1")] }],
  [/\/clients\/c1\/contact-preferences/, { state: "unset", offsetsMinutes: [], telegramAvailable: true, phoneAvailable: false, telegramEnabled: true, callEnabled: true }],
  [/\/clients\/c1\/marketing-consent/, { channels: [], history: [] }],
  [/\/clients\/c1\/coupons/, []],
  [
    /\/clients\/c1$/,
    {
      client,
      notes: [{ id: "n1", body: "Latex", createdAt: "2026-10-01T10:00:00+00:00" }],
      history: [
        appt("h1", { promotionId: "p1", coupon: { id: "cp", kind: "personal", promotionName: "Autumn", outcome: "applied" } }),
        appt("h2", { status: "cancelled", cancelledAt: "2026-09-30T16:00:00+00:00", cancelledBy: { type: "client" } }),
      ],
    },
  ],
  [/\/clients\?/, [client, { ...client, id: "c2", fullName: "Iza", visits: 0, lastVisitAt: null }]],
  [/\/locations$/, [{ id: "L1", name: "Centrum", timezone: TZ, currency: "PLN", isActive: true, closedWeekdays: [], workingHours: null }]],
  [/\/inventory\/alerts/, { items: [], hasMore: false }],
  [/./, []],
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(routes.find(([re]) => re.test(String(url)))![1])));
});
afterEach(() => vi.unstubAllGlobals());

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN", timeZone: TZ });

describe("pl на HTTP-клієнті: дані з api/ без українських текстів", () => {
  it("огляд", async () => {
    renderPl(<OverviewScreen />);
    expect(await screen.findByText("Wizyty dzisiaj")).toBeInTheDocument();
    expect(screen.getByText("Wolne terminy")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("список клієнтів", async () => {
    renderPl(<ClientsListScreen />);
    expect(await screen.findByText("Nie było jeszcze wizyt")).toBeInTheDocument();
    expect(screen.getByText("Wizyty: 2 · ostatnia 5 października")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("профіль клієнта: візити, акції, нотатки", async () => {
    const user = userEvent.setup();
    renderPl(<ClientProfileScreen id="c1" />);
    expect(await screen.findByText("Nie podano kontaktów")).toBeInTheDocument();
    expect(screen.getByText("Program lojalnościowy nie jest jeszcze podłączony")).toBeInTheDocument();
    expect(screen.getAllByText("5 października, 10:00")).toHaveLength(2);
    await screen.findByText("Kody rabatowe klienta");
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);

    await user.click(screen.getByRole("button", { name: "Promocje klienta" }));
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
    await user.click(screen.getByRole("button", { name: "Notatki" }));
    expect(screen.getByText("Latex")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });
});
