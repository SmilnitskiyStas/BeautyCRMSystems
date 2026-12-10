import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/lib/i18n/testing";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useErrorText } from "@/features/beauty-auth/use-error-text";

const h = vi.hoisted(() => ({
  path: "/beauty/inbox",
  auth: { user: { id: "u", email: "e", fullName: "Demo", role: "owner" }, logout: async () => {} },
}));

vi.mock("next/navigation", () => ({ usePathname: () => h.path, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/beauty-auth/components/auth-provider", () => ({ useAuth: () => h.auth, AuthGate: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../api", () => ({
  beautyApi: new Proxy({}, { get: () => async () => ({ items: [], meta: { needsReplyCount: 2 } }) }),
}));

import { SideNav } from "./admin-shell";

function nav(locale: "uk" | "pl") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithI18n(
    <QueryClientProvider client={qc}>
      <SideNav />
    </QueryClientProvider>,
    { locale },
  );
}

function ErrorLine({ error, kind = "error" }: { error: unknown; kind?: "error" | "auth" | "feedback" }) {
  const text = useErrorText();
  return <p>{text[kind](error)}</p>;
}

beforeEach(() => {
  window.localStorage.clear();
  h.path = "/beauty/inbox";
});

describe("i18n: навігація адмінки", () => {
  it("pl: пункти, групи, aria-label, кнопки й підпис бейджа польською", async () => {
    nav("pl");
    expect(screen.getByLabelText("Menu główne")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Codzienna praca/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Analityka i AI/ })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Rozmowy/ });
    expect(link).toHaveAttribute("href", "/beauty/inbox");
    await waitFor(() => expect(within(link).getByTestId("inbox-badge")).toHaveTextContent("2"));
    expect(link).toHaveAccessibleName("Rozmowy, wymaga odpowiedzi: 2");
    expect(screen.getByRole("link", { name: "Połączenia" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zgłoszenie dla deweloperów" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wyloguj" })).toBeInTheDocument();
    expect(screen.getByText("Dyrektor")).toBeInTheDocument();
    expect(screen.queryByText("Розмови")).not.toBeInTheDocument();
  });

  it("uk: тексти без змін", async () => {
    nav("uk");
    expect(screen.getByLabelText("Головне меню")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Щоденна робота/ })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Розмови/ });
    await waitFor(() => expect(link).toHaveAccessibleName("Розмови, потрібна відповідь: 2"));
    expect(screen.getByRole("button", { name: "Звернення до розробників" })).toBeInTheDocument();
    expect(screen.getByText("Директор")).toBeInTheDocument();
  });
});

describe("i18n: повідомлення помилок", () => {
  const invalid = new BeautyApiError(401, "invalid_credentials", "english");

  it("pl і uk для коду, статусу, auth-варіанта", () => {
    const { unmount } = renderWithI18n(<ErrorLine error={invalid} />, { locale: "pl" });
    expect(screen.getByText("Nieprawidłowy adres e-mail lub hasło")).toBeInTheDocument();
    unmount();
    renderWithI18n(<ErrorLine error={invalid} />, { locale: "uk" });
    expect(screen.getByText("Невірна пошта або пароль")).toBeInTheDocument();
  });

  it("pl: auth rate_limited, невідомий код 500 і параметризований Retry-After", () => {
    const { unmount } = renderWithI18n(<ErrorLine kind="auth" error={new BeautyApiError(429, "rate_limited", "x")} />, { locale: "pl" });
    expect(screen.getByText("Zbyt wiele prób. Spróbuj później")).toBeInTheDocument();
    unmount();
    const r2 = renderWithI18n(<ErrorLine error={new BeautyApiError(500, "boom", "x")} />, { locale: "pl" });
    expect(screen.getByText("Błąd serwera. Spróbuj później.")).toBeInTheDocument();
    r2.unmount();
    renderWithI18n(<ErrorLine kind="feedback" error={new BeautyApiError(429, "rate_limited", "x", 150)} />, { locale: "pl" });
    expect(screen.getByText("Wysłano już zbyt wiele zgłoszeń. Spróbuj ponownie mniej więcej za 3 min.")).toBeInTheDocument();
  });
});
