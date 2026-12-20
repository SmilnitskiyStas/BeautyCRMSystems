import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceCategoryStyle, ServiceItem } from "../types";

const getServices = vi.fn<() => Promise<ServiceItem[]>>();
const getServiceCategories = vi.fn<() => Promise<ServiceCategoryStyle[]>>();
vi.mock("../api", () => ({ beautyApi: { getServices: () => getServices(), getServiceCategories: () => getServiceCategories() } }));

import { CategoryCombobox } from "./category-combobox";

const svc = (id: string, category: string | null): ServiceItem => ({ id, name: `S${id}`, category, durationMinutes: 30 });

function Host({ onSubmit, onEsc }: { onSubmit?: (v: string) => void; onEsc?: () => void }) {
  const [v, setV] = useState("");
  return (
    <form
      onKeyDown={(e) => e.key === "Escape" && onEsc?.()}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(v);
      }}
    >
      <CategoryCombobox label="Категорія" value={v} onChange={setV} maxLength={100} />
      <button type="submit">ok</button>
    </form>
  );
}

function setup(props: Parameters<typeof Host>[0] = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <Host {...props} />
    </QueryClientProvider>,
  );
  return user;
}

const names = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  getServices.mockReset().mockResolvedValue([svc("1", "Нігті"), svc("2", " волосся "), svc("3", "ВОЛОССЯ"), svc("4", null), svc("5", "  ")]);
  getServiceCategories.mockReset().mockResolvedValue([{ name: "Брови", color: "rose" }, { name: "нігті", color: "blue" }]);
});

describe("CategoryCombobox", () => {
  it("показує унікальні категорії послуг і збережені, за алфавітом", async () => {
    const user = setup();
    const box = screen.getByRole("combobox", { name: "Категорія" });
    expect(box).toHaveAttribute("aria-autocomplete", "list");
    expect(box).toHaveAttribute("aria-expanded", "false");
    await user.click(box);
    expect(box).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(names()).toEqual(["Брови", "волосся", "Нігті"]));
  });

  it("фільтрує за введеним і пропонує створити нову", async () => {
    const user = setup();
    const box = screen.getByRole("combobox");
    await user.click(box);
    await screen.findByRole("option", { name: "Брови" });
    await user.type(box, "ні");
    expect(names()).toEqual(["Нігті", "Створити «ні»"]);
    await user.clear(box);
    await user.type(box, "нігті");
    expect(names()).toEqual(["Нігті"]); // точний збіг без регістру - без «Створити»
  });

  it("вибір мишею", async () => {
    const onSubmit = vi.fn();
    const user = setup({ onSubmit });
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Брови" }));
    expect(screen.getByRole("combobox")).toHaveValue("Брови");
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "ok" }));
    expect(onSubmit).toHaveBeenCalledWith("Брови");
  });

  it("клавіатура: ArrowDown + Enter вибирає; Enter на закритому списку сабмітить", async () => {
    const onSubmit = vi.fn();
    const user = setup({ onSubmit });
    const box = screen.getByRole("combobox");
    await screen.findByText("ok");
    await waitFor(() => expect(getServices).toHaveBeenCalled());
    await user.tab();
    await screen.findByRole("option", { name: "Брови" });
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(box).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "волосся" }).id);
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("волосся");
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("волосся");
  });

  it("створення нової категорії", async () => {
    const onSubmit = vi.fn();
    const user = setup({ onSubmit });
    const box = screen.getByRole("combobox");
    await user.click(box);
    await screen.findByRole("option", { name: "Брови" });
    await user.type(box, "Масаж");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(box).toHaveValue("Масаж");
    await user.click(screen.getByRole("button", { name: "ok" }));
    expect(onSubmit).toHaveBeenCalledWith("Масаж");
  });

  it("Esc закриває список, а не форму; Tab і клік поза списком закривають", async () => {
    const onEsc = vi.fn();
    const user = setup({ onEsc });
    const box = screen.getByRole("combobox");
    await user.click(box);
    await user.keyboard("{Escape}");
    expect(box).toHaveAttribute("aria-expanded", "false");
    expect(onEsc).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onEsc).toHaveBeenCalledTimes(1); // закритий список - Esc іде батькові
    await user.keyboard("{ArrowDown}");
    expect(box).toHaveAttribute("aria-expanded", "true");
    await user.tab();
    expect(box).toHaveAttribute("aria-expanded", "false");
    await user.click(box);
    await user.click(document.body);
    expect(box).toHaveAttribute("aria-expanded", "false");
  });

  it("кнопка-шеврон відкриває і закриває список", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Показати категорії" }));
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Сховати категорії" }));
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-expanded", "false");
  });

  it("порожній список: підказка", async () => {
    getServices.mockResolvedValue([]);
    getServiceCategories.mockResolvedValue([]);
    const user = setup();
    await user.click(screen.getByRole("combobox"));
    const list = screen.getByRole("listbox");
    expect(within(list).getByText("Категорій ще немає — введіть назву нової")).toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});
