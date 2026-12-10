import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BeautyApiError, describeError, errorText } from "@/features/beauty-auth/errors";
import { requireCurrency, requireTimeZone } from "@/lib/i18n/config";
import { networkMoney, setActiveMoney } from "@/lib/i18n/currency";
import { renderWithI18n } from "@/lib/i18n/testing";
import { money } from "../format";
import { orderTotalLabel } from "../inventory/orders";
import { LocationForm } from "./location-form";

const api = vi.hoisted(() => ({ getManagedLocations: vi.fn(), createLocation: vi.fn() }));
vi.mock("../api", () => ({ beautyApi: api }));

afterEach(() => {
  setActiveMoney({ currency: "UAH" });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("§37.6 fallback", () => {
  it("валідне значення без warn, відсутнє чи невалідне - fallback із warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(requireTimeZone("Europe/Warsaw")).toBe("Europe/Warsaw");
    expect(requireCurrency("PLN")).toBe("PLN");
    expect(warn).not.toHaveBeenCalled();
    expect([requireTimeZone(undefined), requireTimeZone("Nope/Zone")]).toEqual(["Europe/Kyiv", "Europe/Kyiv"]);
    expect([requireCurrency(undefined), requireCurrency("pln")]).toEqual(["UAH", "UAH"]);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("у production мовчить", () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    requireCurrency(undefined);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("валюта сум", () => {
  it("мережа, замовлення за знімком, мішані валюти", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(networkMoney([])).toEqual({ currency: "UAH" });
    expect(networkMoney([{ currency: "PLN" }, { currency: "UAH" }])).toEqual({ currency: "PLN", currencyDisplay: "code" });
    setActiveMoney(networkMoney([{ currency: "PLN" }]));
    expect(money(900)).toBe("900 zł");
    expect(orderTotalLabel({ total: 50, currency: "UAH" })).toBe("50 ₴");
  });

  it("тексти помилок", () => {
    const e = (status: number, code: string, body = {}) =>
      errorText(describeError(new BeautyApiError(status, code, code, undefined, undefined, undefined, undefined, undefined, body))!);
    expect(e(409, "currency_mismatch", { networkCurrency: "PLN" })).toContain("одну валюту (PLN)");
    expect(e(409, "currency_locked")).toContain("Валюту не можна змінити");
    expect(e(422, "invalid_currency")).toBe("Оберіть валюту зі списку");
    expect(e(409, "online_payment_unavailable")).toContain("Онлайн-оплата недоступна");
  });
});

describe("дефолти нового закладу", () => {
  const open = (locale: "uk" | "pl") =>
    renderWithI18n(
      <QueryClientProvider client={new QueryClient()}>
        <LocationForm location={null} />
      </QueryClientProvider>,
      { locale },
    );

  it("pl без закладів: Warsaw і PLN", async () => {
    api.getManagedLocations.mockResolvedValue([]);
    open("pl");
    expect(screen.getByLabelText("Waluta")).toHaveValue("PLN");
    expect(screen.getByDisplayValue("Europe/Warsaw")).toBeInTheDocument();
  });

  it("pl з мережею UAH: валюта мережі; вибір користувача зберігається", async () => {
    api.getManagedLocations.mockResolvedValue([{ currency: "UAH" }]);
    open("pl");
    await vi.waitFor(() => expect(screen.getByLabelText("Waluta")).toHaveValue("UAH"));
    fireEvent.change(screen.getByLabelText("Waluta"), { target: { value: "PLN" } });
    expect(screen.getByLabelText("Waluta")).toHaveValue("PLN");
  });
});
