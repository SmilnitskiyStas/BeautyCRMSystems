import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl";
import { createFormatter, dateTimeLabel, money, moneyExact, percent, shortDate, weekDayLabels, weekRange } from "./format";
import { getMessages } from "./messages";

const UK = { locale: "uk", currency: "UAH" } as const;
const PL = { locale: "pl", currency: "PLN" } as const;

describe("гроші", () => {
  it("UAH: «900 ₴», PLN: «900 zł» (звичайний пробіл)", () => {
    expect(money(UK, 900)).toBe("900 ₴");
    expect(money(PL, 900)).toBe("900 zł");
    expect(money(UK, 1234.5)).toBe("1 234,5 ₴");
    expect(money(PL, 12345)).toBe("12 345 zł");
  });
  it("moneyExact: копійки лише коли є, мінус U+2212", () => {
    expect(moneyExact(UK, 111.1)).toBe("111,10 ₴");
    expect(moneyExact(PL, 111.1)).toBe("111,10 zł");
    expect(moneyExact(UK, 900)).toBe("900 ₴");
    expect(moneyExact(PL, -50)).toBe("−50 zł");
    expect(moneyExact(UK, -0.001)).toBe("0 ₴");
  });
  it("валюта береться з контексту, а не з мови", () => {
    expect(money({ locale: "pl", currency: "UAH" }, 900)).toBe("900 ₴");
    expect(money({ locale: "uk", currency: "PLN" }, 900)).toBe("900 zł");
  });
  it("відсотки", () => {
    expect(percent(UK, 42.5)).toBe("42,5%");
    expect(percent(PL, -3)).toBe("−3%");
    expect(percent(PL, null)).toBe("—");
  });
});

describe("дати й час", () => {
  it("календарна дата форматується в UTC", () => {
    expect(shortDate(UK, "2026-10-05")).toMatch(/^5 жовт/);
    expect(shortDate(PL, "2026-10-05")).toMatch(/^5 paź/);
  });
  // Обидві зони переходять на літній час в один момент (01:00 UTC), різниця Kyiv-Warsaw завжди 1 год.
  it.each([
    ["2026-03-28T22:30:00Z", "00:30", "23:30"], // до переходу: EET +2 / CET +1
    ["2026-03-29T10:00:00Z", "13:00", "12:00"], // після: EEST +3 / CEST +2
    ["2026-10-25T00:30:00Z", "03:30", "02:30"], // до зимового: EEST / CEST
    ["2026-10-25T01:30:00Z", "03:30", "02:30"], // після: EET +2 / CET +1
  ])("момент %s: Kyiv %s, Warsaw %s", (iso, kyiv, warsaw) => {
    expect(dateTimeLabel(UK, iso, "Europe/Kyiv")).toMatch(new RegExp(`, ${kyiv}$`));
    expect(dateTimeLabel(PL, iso, "Europe/Warsaw")).toMatch(new RegExp(`, ${warsaw}$`));
  });
  it("перехід через північ у різних зонах", () => {
    expect(dateTimeLabel(UK, "2026-03-28T22:30:00Z", "Europe/Kyiv")).toMatch(/^29 бер/);
    expect(dateTimeLabel(PL, "2026-03-28T22:30:00Z", "Europe/Warsaw")).toMatch(/^28 mar/);
  });
  it("без зони: ctx.timeZone, інакше Europe/Kyiv (не UTC); локальний рядок - як є", () => {
    expect(dateTimeLabel(PL, "2026-10-25T01:30:00Z")).toMatch(/, 03:30$/);
    expect(dateTimeLabel({ ...PL, timeZone: "Europe/Warsaw" }, "2026-10-25T01:30:00Z")).toMatch(/, 02:30$/);
    expect(dateTimeLabel(UK, "2026-10-05T10:30")).toMatch(/^5 жовт.*, 10:30$/);
  });
  it("тиждень: пн перший, перша літера велика", () => {
    expect(weekDayLabels(UK, "2026-10-26")[0]).toBe("Пн 26");
    expect(weekDayLabels(PL, "2026-10-26")[0]).toBe("Pon. 26");
    expect(weekDayLabels(PL, "2026-10-26")).toHaveLength(7);
    expect(weekRange(UK, "2026-10-26")).toBe("26 жовтня – 1 листопада");
  });
  it("createFormatter підставляє контекст", () => {
    const f = createFormatter({ locale: "pl", currency: "PLN", timeZone: "Europe/Warsaw" });
    expect(f.money(900)).toBe("900 zł");
    expect(f.relative(-1, "day")).toBe("wczoraj");
    expect(f.collator().compare("ł", "z")).toBeLessThan(0);
  });
});

describe("множини (ICU у словниках)", () => {
  const t = (locale: "uk" | "pl") => createTranslator({ locale, messages: getMessages(locale), namespace: "common" });
  it("pl: one/few/many/other", () => {
    const pl = t("pl");
    const cases: [number, string][] = [
      [0, "0 wizyt"], [1, "1 wizyta"], [2, "2 wizyty"], [4, "4 wizyty"], [5, "5 wizyt"],
      [12, "12 wizyt"], [22, "22 wizyty"], [25, "25 wizyt"], [1.5, "1,5 wizyty"],
    ];
    for (const [n, s] of cases) expect(pl("counts.visits", { count: n })).toBe(s);
  });
  it("uk: one/few/many/other", () => {
    const uk = t("uk");
    const cases: [number, string][] = [[1, "1 запис"], [2, "2 записи"], [5, "5 записів"], [11, "11 записів"], [21, "21 запис"], [1.5, "1,5 запису"]];
    for (const [n, s] of cases) expect(uk("counts.visits", { count: n })).toBe(s);
    expect(uk("counts.completedVisits", { count: 3 })).toBe("3 завершені записи");
  });
});
