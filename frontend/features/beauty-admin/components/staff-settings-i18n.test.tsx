import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

const auth = { user: { id: "u", email: "e", fullName: "n", role: "owner", specialistId: null } };
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("./ai-settings-section", () => ({ AiSettingsSection: () => null }));
vi.mock("./reminder-settings-section", () => ({ ReminderSettingsSection: () => null }));
vi.mock("../api", () => ({
  beautyApi: {
    getManagedLocations: () =>
      Promise.resolve([{ id: "l", name: "Centrum", address: "", phone: "", timezone: "Europe/Warsaw", isActive: true, workingHours: { mon: [{ from: "09:00", to: "18:00" }] }, closedWeekdays: ["sun"] }]),
    getStaff: () => Promise.resolve([]),
    getCancellationSettings: () =>
      Promise.resolve({ windowHours: 12, refundPercentInWindow: 50, refundPercentOutside: 100, deductFee: false, feePercent: 0, showTermsToClient: true, customTermsText: null }),
  },
}));

import { LocationsScreen } from "./locations-screen";
import { SettingsScreen } from "./settings-screen";

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });
const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;

describe("pl smoke: заклади й налаштування", () => {
  it("список закладів без кирилиці", async () => {
    renderPl(<LocationsScreen />);
    expect(await screen.findByText("Czynne: Pn 09:00–18:00")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("налаштування повернень без кирилиці, суми в zł", async () => {
    renderPl(<SettingsScreen />);
    expect(await screen.findByText("Tak zobaczy to klient")).toBeInTheDocument();
    expect(document.body.textContent).toContain("500 zł");
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });
});
