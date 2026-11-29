import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_LOCATIONS, STAFF, appointmentsSeed } from "../../beauty-shared/demo-seed";
import { INITIAL_CHANNELS } from "../api/mock-data";
import { createMockInbox } from "../api/mock-inbox";
import { inPeriod, isHandled } from "../inbox-logic";
import type { ConversationList } from "../types";

const h = vi.hoisted(() => ({
  api: {} as Record<string, (...a: unknown[]) => unknown>,
  auth: { user: { id: "u", email: "e", fullName: "n", role: "owner" } },
}));

vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => h.auth }));
vi.mock("../api", () => ({
  beautyApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => h.api[k](...a) }),
}));

import { InboxScreen } from "./inbox-screen";

const DAY = 86_400_000;
const AGES = [0, 2 * DAY, 10 * DAY, 60 * DAY, 60 * DAY, 60 * DAY];
let base: ConversationList;

beforeEach(async () => {
  const appts = appointmentsSeed();
  const real = createMockInbox({
    role: () => "owner",
    wait: false,
    locations: () => DEMO_LOCATIONS,
    appointments: () => appts,
    channels: () => structuredClone(INITIAL_CHANNELS),
    staffName: (id) => STAFF.find((m) => m.id === id)?.name ?? "",
  });
  const all = await real.getConversations({ filter: "all" });
  const t = Date.now();
  base = { ...all, items: all.items.map((c, i) => ({ ...c, lastMessageAt: new Date(t - (AGES[i] ?? 60 * DAY)).toISOString() })) };
  h.api = {
    getConversations: async (q: unknown) => {
      const { filter, locationId } = q as { filter: string; locationId?: string };
      return { ...base, items: base.items.filter((c) => (filter === "all" || !!c.awaitingStaffSince) && (!locationId || c.location?.id === locationId)) };
    },
    getConversation: async () => new Promise(() => {}),
    getLocations: async () => structuredClone(DEMO_LOCATIONS),
  };
});

function renderInbox() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InboxScreen />
    </QueryClientProvider>,
  );
}
const rows = async () => within(await screen.findByRole("list", { name: "Список розмов" })).getAllByRole("button");

describe("inPeriod", () => {
  const now = new Date("2026-06-10T12:00:00Z");
  it("межі днів", () => {
    expect(inPeriod("2026-06-10T01:00:00Z", "today", "UTC", now)).toBe(true);
    expect(inPeriod("2026-06-09T23:00:00Z", "today", "UTC", now)).toBe(false);
    expect(inPeriod("2026-06-09T23:00:00Z", "yesterday", "UTC", now)).toBe(true);
    expect(inPeriod("2026-06-04T10:00:00Z", "7d", "UTC", now)).toBe(true);
    expect(inPeriod("2026-06-03T10:00:00Z", "7d", "UTC", now)).toBe(false);
    expect(inPeriod("2026-05-12T10:00:00Z", "30d", "UTC", now)).toBe(true);
    expect(inPeriod("2020-01-01T00:00:00Z", "all", "UTC", now)).toBe(true);
  });
});

describe("фільтри розмов на клієнті", () => {
  it("«Опрацьовано» показує лише розмови без очікування персоналу", async () => {
    renderInbox();
    await rows();
    await userEvent.click(screen.getByRole("button", { name: "Опрацьовано" }));
    expect(screen.getByRole("button", { name: "Опрацьовано" })).toHaveAttribute("aria-pressed", "true");
    const expected = base.items.filter(isHandled).length;
    await waitFor(async () => expect(await rows()).toHaveLength(expected));
    expect(expected).toBeLessThan(base.items.length);
  });

  it("період «Сьогодні» і «7 днів» відсікає старі; «Усі дати» повертає все", async () => {
    renderInbox();
    await rows();
    await userEvent.click(screen.getByRole("button", { name: "Усі" }));
    await waitFor(async () => expect(await rows()).toHaveLength(6));
    await userEvent.selectOptions(screen.getByLabelText("Період"), "today");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    await userEvent.selectOptions(screen.getByLabelText("Період"), "7d");
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    await userEvent.selectOptions(screen.getByLabelText("Період"), "all");
    await waitFor(async () => expect(await rows()).toHaveLength(6));
  });

  it("комбінація із закладом і порожній стан", async () => {
    renderInbox();
    await rows();
    await userEvent.click(screen.getByRole("button", { name: "Усі" }));
    await waitFor(async () => expect(await rows()).toHaveLength(6));
    await userEvent.selectOptions(screen.getByLabelText("Період"), "today");
    const loc = base.items[0].location?.id ?? "";
    const other = DEMO_LOCATIONS.find((l) => l.id !== loc)!.id;
    await userEvent.selectOptions(screen.getByLabelText("Заклад"), other);
    expect(await screen.findByText("За вибраними фільтрами розмов немає")).toBeInTheDocument();
  });
});
