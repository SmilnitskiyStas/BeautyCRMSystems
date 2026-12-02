import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { INITIAL_CHANNELS, MOCK_CAPABILITIES } from "../api/mock-data";
import type { ChannelConfig } from "../types";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

const getChannels = vi.fn<() => Promise<ChannelConfig[]>>();
const connectChannel = vi.fn<(input: { id: string; secret: string }) => Promise<ChannelConfig>>();
const disconnectChannel = vi.fn<(id: string) => Promise<ChannelConfig>>();
vi.mock("../api", () => ({
  beautyApi: {
    getChannels: () => getChannels(),
    connectChannel: (input: { id: string; secret: string }) => connectChannel(input),
    disconnectChannel: (id: string) => disconnectChannel(id),
  },
}));

import { ChannelsScreen } from "./channels-screen";

let channels: ChannelConfig[];
const byId = (id: string) => channels.find((c) => c.id === id)!;
function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ChannelsScreen />
    </QueryClientProvider>,
  );
}
const select = async (name: RegExp) => userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  channels = structuredClone(INITIAL_CHANNELS);
  getChannels.mockReset().mockImplementation(async () => structuredClone(channels));
  connectChannel.mockReset();
  disconnectChannel.mockReset();
});

describe("підключення каналу (§36.3)", () => {
  it("показує привʼязаний акаунт і помилку з формою нового токена", async () => {
    Object.assign(byId("tg"), { externalAccountLabel: "@salon_bot", lastError: "token_invalid", lastErrorAt: "2026-12-02T10:00:00Z" });
    renderScreen();
    expect(await screen.findByTestId("channel-account")).toHaveTextContent("@salon_bot");
    expect(screen.getByTestId("channel-error")).toHaveTextContent("відхилив токен");
    expect(screen.getByRole("button", { name: "Зберегти новий токен" })).toBeInTheDocument();
  });

  it("без нових полів (старий backend) блоку акаунта, помилки й повторного підключення немає", async () => {
    renderScreen();
    await screen.findByTestId("telegram-buttons");
    expect(screen.queryByTestId("channel-account")).not.toBeInTheDocument();
    expect(screen.queryByTestId("channel-error")).not.toBeInTheDocument();
    await select(/Instagram/);
    expect(screen.queryByRole("button", { name: "Зберегти новий токен" })).not.toBeInTheDocument();
  });

  it("Instagram без привʼязаного акаунта пропонує перепідключення", async () => {
    byId("ig").capabilities = MOCK_CAPABILITIES.ig;
    renderScreen();
    await select(/Instagram/);
    expect(screen.getByText(/Акаунт ще не привʼязано/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Зберегти новий токен" })).toBeInTheDocument();
  });

  it("канал без підтримки підключення не має форми", async () => {
    renderScreen();
    await select(/WhatsApp/);
    expect(screen.getByText("Підключення WhatsApp Business поки недоступне.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it.each([
    [409, "external_account_in_use", "уже підключено до іншого каналу"],
    [422, "token_invalid", "відхилив токен"],
    [502, "provider_unavailable", "звʼязатися з месенджером"],
    [409, "external_account_change_forbidden", "розмови іншого акаунта"],
    [422, "external_account_mismatch", "іншому акаунту"],
  ])("помилка %i %s - текст українською", async (status, code, expected) => {
    byId("tg").connected = false;
    connectChannel.mockRejectedValue(new BeautyApiError(status, code, "raw message"));
    const user = userEvent.setup();
    renderScreen();
    await user.type(await screen.findByLabelText("Токен бота"), "x");
    await user.click(screen.getByRole("button", { name: "Підключити Telegram" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(expected);
    expect(alert).not.toHaveTextContent("raw message");
  });

  it("канал без ШІ: немає перемикачів і прев'ю ШІ та запису", async () => {
    Object.assign(byId("ig"), { booking: true, capabilities: MOCK_CAPABILITIES.ig, externalAccountId: "1" });
    renderScreen();
    await select(/Instagram/);
    expect(screen.getByText(/будуть пізніше/)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "AI-агент спілкується з клієнтами" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Запис клієнтів через канал" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Як діє AI-агент")).not.toBeInTheDocument();
    expect(screen.queryByText(/Запис створено в чаті/)).not.toBeInTheDocument();
    expect(screen.getByRole("log")).toHaveTextContent("Менеджер відповість");
  });

  it("фокус підтвердження: «Залишити» з описом, назад на «Відключити», після успіху на заголовок", async () => {
    disconnectChannel.mockImplementation(async () => ({ ...byId("tg"), connected: false, maskedSecret: null }));
    const user = userEvent.setup();
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "Відключити канал" }));
    const keep = screen.getByRole("button", { name: "Залишити" });
    expect(keep).toHaveFocus();
    expect(keep).toHaveAccessibleDescription(/Розмови залишаться/);
    expect(screen.getByRole("button", { name: "Так, відключити" })).toHaveAccessibleDescription(/Розмови залишаться/);
    await user.click(keep);
    expect(screen.getByRole("button", { name: "Відключити канал" })).toHaveFocus();
    const status = screen.getByTestId("channel-status");
    await user.click(screen.getByRole("button", { name: "Відключити канал" }));
    await user.click(screen.getByRole("button", { name: "Так, відключити" }));
    await waitFor(() => expect(status).toHaveTextContent("Канал відключено"));
    expect(screen.getByRole("heading", { level: 2, name: "Telegram" })).toHaveFocus();
  });

  it("після підключення статус і фокус на заголовку, хоча форма вже зникла", async () => {
    byId("tg").connected = false;
    connectChannel.mockImplementation(async () => ({ ...byId("tg"), connected: true }));
    const user = userEvent.setup();
    renderScreen();
    await user.type(await screen.findByLabelText("Токен бота"), "x");
    const status = screen.getByTestId("channel-status");
    await user.click(screen.getByRole("button", { name: "Підключити Telegram" }));
    await waitFor(() => expect(status).toHaveTextContent("Канал підключено"));
    expect(screen.queryByLabelText("Токен бота")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Telegram" })).toHaveFocus();
  });

  it("«Відключити» з підтвердженням викликає disconnect", async () => {
    disconnectChannel.mockImplementation(async () => ({ ...byId("tg"), connected: false, maskedSecret: null }));
    const user = userEvent.setup();
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "Відключити канал" }));
    expect(screen.getByText(/Розмови залишаться/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Так, відключити" }));
    await waitFor(() => expect(disconnectChannel).toHaveBeenCalledWith("tg"));
  });
});
