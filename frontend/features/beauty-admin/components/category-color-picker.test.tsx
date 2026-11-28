import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { ServiceCategoryColor } from "../types";
import { CategoryColorPicker } from "./category-color-picker";

function Harness({ initial = null }: { initial?: ServiceCategoryColor | null }) {
  const [v, setV] = useState<ServiceCategoryColor | null>(initial);
  return <CategoryColorPicker value={v} onChange={setV} autoKey="hair" />;
}

describe("CategoryColorPicker", () => {
  it("радіогрупа: за замовчуванням «Авто», вибір і скидання", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("radiogroup", { name: "Колір категорії" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Авто (Зелений)" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Фіолетовий" }));
    expect(screen.getByRole("radio", { name: "Фіолетовий" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Авто (Зелений)" })).not.toBeChecked();
    await user.click(screen.getByRole("radio", { name: /^Авто/ }));
    expect(screen.getByRole("radio", { name: /^Авто/ })).toBeChecked();
  });

  it("стрілки переміщують фокус і вибір; один Tab-stop", async () => {
    const user = userEvent.setup();
    render(<Harness initial="hair" />);
    expect(screen.getAllByRole("radio").filter((r) => r.tabIndex === 0)).toHaveLength(1);
    screen.getByRole("radio", { name: "Зелений" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Фіолетовий" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Фіолетовий" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("radio", { name: /^Авто/ })).toBeChecked();
  });
});
