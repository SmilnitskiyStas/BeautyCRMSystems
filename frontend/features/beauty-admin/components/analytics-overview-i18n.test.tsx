import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";
import { networkCsv } from "../analytics/csv";
import { heroKpis } from "../analytics/kpis";
import { createFormatter } from "@/lib/i18n/format";
import { plT, ukT } from "@/lib/i18n/uk";
import type { AnalyticsText } from "../analytics/text";
import type { NetworkAnalytics, NetworkSeries } from "../types";

vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => ({ user: { id: "u", email: "e", fullName: "Anna", role: "owner" } }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../api", () => ({
  beautyApi: new Proxy({}, { get: () => async () => [] }),
}));

import { AnalyticsScreen } from "./analytics-screen";
import { MyRevenueCard } from "./my-revenue-card";

const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;
const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });

const pl: AnalyticsText = {
  t: plT("analytics"),
  fmt: createFormatter({ locale: "pl", currency: "PLN" }),
  duration: (m) => `${m} min`,
};
const net: NetworkAnalytics = {
  fromDate: "2026-10-01", toDate: "2026-10-02", timezone: "Europe/Warsaw",
  totals: { appointments: 4, completed: 2, cancelled: 1, noShow: 1, revenue: 1500, averageCheck: 750, cancellationRate: 0.25, newClients: 1 },
  previous: null,
};
const series: NetworkSeries = { fromDate: "2026-10-01", toDate: "2026-10-02", timezone: "Europe/Warsaw", granularity: "day", points: [] };

describe("pl smoke: аналітика й огляд", () => {
  it("екран аналітики без кирилиці", async () => {
    renderPl(<AnalyticsScreen />);
    expect(await screen.findByText("Analityka i raporty przychodów")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("«Мій виторг» без кирилиці", async () => {
    renderPl(<MyRevenueCard />);
    expect(await screen.findByText("Mój przychód")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(CYRILLIC);
  });

  it("KPI й заголовки CSV польською з валютою PLN", () => {
    const kpis = JSON.stringify(heroKpis(net, undefined, false, pl));
    expect(kpis).toContain("zł");
    expect(kpis).not.toMatch(CYRILLIC);
    const csv = networkCsv(net, series, false, undefined, pl).content;
    expect(csv.split("\r\n")[0]).toContain("Przychód, zł");
    expect(csv).not.toMatch(CYRILLIC);
  });

  it("uk-дефолт не змінився", () => {
    expect(ukT("analytics")("kpi.netIncome")).toBe("Чистий дохід");
  });
});
