import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";

const auth = { user: { id: "u", email: "e", fullName: "n", role: "owner" } };
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => auth }));
vi.mock("@/features/beauty-auth/permissions", () => ({ canViewInventory: () => true, canManageInventory: () => true }));
vi.mock("next/navigation", () => ({ usePathname: () => "/beauty/inventory/orders", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../api", () => ({
  beautyApi: {
    getInventoryScope: () => Promise.resolve({ locations: [], costs: "none", canEditCatalog: true, expiringSoonDays: 30 }),
    getProductOrderCounts: () => Promise.resolve({ paid: 0 }),
    getProductOrders: () => Promise.resolve({ items: [], nextCursor: null }),
  },
}));

import { InventoryOrdersScreen } from "./inventory-orders-screen";
import { orderTotalLabel } from "../inventory/orders";

const renderPl = (ui: ReactElement) =>
  renderWithI18n(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, { locale: "pl", currency: "PLN" });

describe("pl smoke: склад і замовлення", () => {
  it("екран замовлень без кирилиці", async () => {
    renderPl(<InventoryOrdersScreen />);
    expect(await screen.findByText("Brak opłaconych zamówień do wydania.")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/[А-Яа-яЇїІіЄєҐґ]/);
  });

  it("сума замовлення - у його валюті", () => {
    expect(orderTotalLabel({ total: 760, currency: "PLN" }, "pl")).toBe("760 zł");
  });
});
