import { describe, expect, it } from "vitest";
import { categoryColor, categoryColorWith, categoryKey, savedColorMap } from "./category-color";

describe("categoryColor", () => {
  it("волосся -> hair, нігті -> nails, обличчя -> face", () => {
    expect(categoryColor("Волосся")).toBe("bg-(--cat-hair)");
    expect(categoryColor("СТРИЖКИ")).toBe("bg-(--cat-hair)");
    expect(categoryColor("Нігті")).toBe("bg-(--cat-nails)");
    expect(categoryColor("Manicure")).toBe("bg-(--cat-nails)");
    expect(categoryColor("Обличчя")).toBe("bg-(--cat-face)");
    expect(categoryKey("Брови та вії")).toBe("brows");
    expect(categoryKey("Масаж і СПА")).toBe("spa");
  });
  it("невідома категорія: стабільний fallback з палітри", () => {
    const a = categoryColor("Депіляція");
    expect(a).toMatch(/^bg-\(--cat-fb[0-3]\)$/);
    expect(categoryColor("Депіляція")).toBe(a);
  });
  it("без категорії - нейтральний", () => {
    for (const v of [null, undefined, "", "  "]) expect(categoryColor(v)).toBe("bg-(--outline-variant)");
  });
  it("збережений колір має пріоритет над авто (без регістру й пробілів), інакше авто", () => {
    const saved = savedColorMap([{ name: " Волосся ", color: "rose" }]);
    expect(categoryColorWith("волосся", saved)).toBe("bg-(--cat-rose)");
    expect(categoryColorWith("Нігті", saved)).toBe("bg-(--cat-nails)");
    expect(categoryColorWith(null, saved)).toBe("bg-(--outline-variant)");
    expect(categoryColorWith("Волосся", savedColorMap(undefined))).toBe("bg-(--cat-hair)");
  });
});
