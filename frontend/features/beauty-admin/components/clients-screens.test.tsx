import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ClientProfile } from "../types";

const profile: ClientProfile = {
  id: "c1", name: "Олена Кравченко", tag: "vip", contactLine: "+380", kpis: [], promos: [], notes: [], preferences: [], warning: null,
  loyalty: { balance: 0, toNextLevel: 10, progressPct: 0 }, cancelledCount: 3, cancelledByClientCount: 2,
  visits: [
    { id: "v1", startsAt: "2026-10-05T10:00", serviceName: "Манікюр", specialistId: "m", specialistName: "Марина", locationName: "Центр", price: 900, status: "completed", viaPromo: false },
    { id: "v2", startsAt: "2026-10-01T10:00", serviceName: "Стрижка", specialistId: "m", specialistName: "Марина", locationName: "Центр", price: 650, status: "cancelled", viaPromo: false, cancelledAt: "2026-09-30T18:00", cancelledBy: { type: "client" }, cancelReason: "Змінились плани" },
    { id: "v3", startsAt: "2026-10-02T10:00", serviceName: "Педикюр", specialistId: "m", specialistName: "Марина", locationName: "Центр", price: 1000, status: "cancelled", viaPromo: false, cancelledAt: "2026-10-01T09:00", cancelledBy: { type: "staff", name: "Світлана К." } },
    { id: "v4", startsAt: "2026-10-03T10:00", serviceName: "Фарбування", specialistId: "m", specialistName: "Марина", locationName: "Центр", price: 2400, status: "cancelled", viaPromo: false, cancelledBy: { type: "system" } },
  ],
};
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => ({ user: { id: "u", email: "e", fullName: "n", role: "owner" } }) }));
vi.mock("../api", () => ({
  beautyApi: {
    getClient: () => Promise.resolve(profile),
    getContactPreferences: () =>
      Promise.resolve({ state: "unset", offsetsMinutes: [], telegramAvailable: true, phoneAvailable: true, telegramEnabled: true, callEnabled: true }),
  },
}));

import { ClientProfileScreen } from "./clients-screens";

describe("картка клієнта: скасовані візити (розділ 16)", () => {
  it("показує лічильники, хто й коли скасував, причину лише якщо вона є", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientProfileScreen id="c1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("з них скасував клієнт: 2")).toBeInTheDocument();
    expect(screen.getByText("3", { selector: "div" })).toBeInTheDocument();
    const infos = screen.getAllByTestId("visit-cancel-info");
    expect(infos).toHaveLength(3);
    expect(within(infos[0]).getByText("Скасував: клієнт")).toBeInTheDocument();
    expect(within(infos[0]).getByText("30 вер., 18:00")).toBeInTheDocument();
    expect(within(infos[0]).getByText("Причина: Змінились плани")).toBeInTheDocument();
    expect(within(infos[1]).getByText("Скасував: адміністратор (Світлана К.)")).toBeInTheDocument();
    expect(within(infos[1]).queryByText(/Причина/)).not.toBeInTheDocument();
    expect(within(infos[2]).getByText("Скасував: система")).toBeInTheDocument();
  });
});
