import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

const auth = { user: { id: "u", email: "e", fullName: "n", role: "owner" } };
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("../api", () => ({
  beautyApi: {
    getChannels: () =>
      Promise.resolve([{ id: "web", name: "W", icon: "W", connected: false, inbox: true, booking: false, ai: false, mode: "suggest", greeting: "", handoff: { negative: true, payment: true, human: true }, maskedSecret: null }]),
    getCallTasks: () => Promise.resolve({ items: [], counts: { open: 0, done: 0, skipped: 0 } }),
    getManagedLocations: () => Promise.resolve([]),
    getLocations: () => Promise.resolve([]),
    getConversations: () => Promise.resolve({ items: [], meta: { needsReplyCount: 0 }, nextCursor: null }),
    getAiRequests: () => Promise.resolve([]),
    getAiSettings: () => Promise.reject(new Error("x")),
    getReminderSettings: () => Promise.resolve({ telegramEnabled: true, callEnabled: true, quietHoursStart: "21:00", quietHoursEnd: "09:00" }),
  },
}));

import { AiScreen } from "./ai-screen";
import { CallsScreen } from "./calls-screen";
import { ChannelsScreen } from "./channels-screen";
import { InboxScreen } from "./inbox-screen";
import { ReminderSettingsSection } from "./reminder-settings-section";

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });
const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;

describe("pl smoke: розмови, канали, дзвінки, нагадування, AI", () => {
  it("канали без кирилиці", async () => {
    renderPl(<ChannelsScreen />);
    expect(await screen.findByText("Tak widzi to klient")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("дзвінки без кирилиці", async () => {
    renderPl(<CallsScreen />);
    expect(await screen.findByText("Do klientów")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("нагадування без кирилиці", async () => {
    renderPl(<ReminderSettingsSection />);
    expect(await screen.findByText("Sposoby przypominania")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("розмови без кирилиці", async () => {
    renderPl(<InboxScreen />);
    expect(await screen.findByText("Brak rozmów czekających na odpowiedź.", { exact: false })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("AI-асистент без кирилиці", () => {
    renderPl(<AiScreen />);
    expect(screen.getByText("Zgłoszenia, rozmowy z klientami i pomoc przy promocjach")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });
});
