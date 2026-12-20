import { describe, expect, it } from "vitest";
import { localeFromAcceptLanguage, negotiateLocale, resolveLocale } from "./config";

describe("resolveLocale", () => {
  it("валідні значення cookie", () => {
    expect(resolveLocale("pl")).toBe("pl");
    expect(resolveLocale("uk")).toBe("uk");
  });
  it("невідоме, порожнє й відсутнє -> uk", () => {
    for (const raw of ["en", "PL", "", " pl", null, undefined, "pl-PL"]) expect(resolveLocale(raw)).toBe("uk");
  });
});

describe("negotiateLocale", () => {
  it("cookie важливіша за Accept-Language", () => {
    expect(negotiateLocale("uk", "pl-PL,pl;q=0.9")).toBe("uk");
    expect(negotiateLocale("pl", "uk-UA")).toBe("pl");
  });
  it("без cookie: перший збіг pl*/uk* з Accept-Language", () => {
    expect(negotiateLocale(undefined, "pl-PL,pl;q=0.9,en;q=0.8")).toBe("pl");
    expect(negotiateLocale(undefined, "en-US,uk;q=0.8,pl;q=0.5")).toBe("uk");
    expect(localeFromAcceptLanguage("en-US,de")).toBeUndefined();
  });
  it("невалідна cookie ігнорується; без збігів -> uk", () => {
    expect(negotiateLocale("xx", "pl")).toBe("pl");
    expect(negotiateLocale(undefined, "en-US")).toBe("uk");
    expect(negotiateLocale(null, null)).toBe("uk");
  });
});
