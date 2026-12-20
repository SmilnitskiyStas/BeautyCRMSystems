import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

const auth = { user: { id: "u", email: "e", fullName: "n", role: "owner" } };
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../api", () => ({
  beautyApi: {
    getCampaigns: () => Promise.resolve({ items: [], nextCursor: null }),
    getPromotions: () => Promise.resolve([]),
    getPriceList: () => Promise.resolve([]),
    getLocations: () => Promise.resolve([]),
  },
}));

import { CampaignWizard } from "./campaign-wizard";
import { CampaignsScreen } from "./campaigns-screen";

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });
const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;

describe("pl smoke: маркетинг", () => {
  it("список кампаній без кирилиці", async () => {
    renderPl(<CampaignsScreen />);
    expect(await screen.findByText("Nie ma jeszcze kampanii.", { exact: false })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("перший крок майстра без кирилиці", async () => {
    renderPl(<CampaignWizard />);
    expect(await screen.findByText("Aktualność (bez promocji)")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });
});
