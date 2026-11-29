import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PrimaryButton, SecondaryButton } from "./ui";

describe.each([
  ["PrimaryButton", PrimaryButton, "bg-(--accent)"],
  ["SecondaryButton", SecondaryButton, "bg-white"],
])("%s", (_name, Btn, look) => {
  it("рендерить button type=button за замовчуванням, type перекривається", () => {
    render(
      <>
        <Btn>Один</Btn>
        <Btn type="submit">Два</Btn>
      </>,
    );
    expect(screen.getByRole("button", { name: "Один" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Два" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("button", { name: "Один" }).className).toContain(look);
  });

  it("з href рендерить посилання з тим самим виглядом", () => {
    render(<Btn href="/x">Перейти</Btn>);
    const a = screen.getByRole("link", { name: "Перейти" });
    expect(a).toHaveAttribute("href", "/x");
    expect(a.className).toContain(look);
  });

  it("disabled та aria-disabled передаються", () => {
    render(
      <>
        <Btn disabled>Off</Btn>
        <Btn aria-disabled="true">Aria</Btn>
      </>,
    );
    expect(screen.getByRole("button", { name: "Off" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aria" })).toHaveAttribute("aria-disabled", "true");
  });
});
