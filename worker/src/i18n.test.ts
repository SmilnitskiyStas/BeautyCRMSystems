import { describe, expect, it } from "vitest";
import { DEFAULT_LANG, formatMoney, formatVisitLong, formatVisitShort, normalizeLang, STRINGS, tr } from "./i18n";
import { buildReminderText } from "./jobs/reminder-time";
import { makeDeps } from "./testing/fakes";
import type { ClientInfo } from "./ports";
import { processConfirmation } from "./jobs/beauty-confirmation";
import { processReviewRequest } from "./jobs/beauty-review";

const KYIV = "Europe/Kyiv";
const placeholders = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(",");

describe("worker i18n", () => {
  it("dictionaries_have-identical-key-sets_and-placeholders", () => {
    expect(Object.keys(STRINGS.en).sort()).toEqual(Object.keys(STRINGS.uk).sort());
    expect(Object.keys(STRINGS.pl).sort()).toEqual(Object.keys(STRINGS.uk).sort());
    for (const k of Object.keys(STRINGS.uk)) expect(placeholders(STRINGS.pl[k]!), `pl:${k}`).toBe(placeholders(STRINGS.uk[k]!));
    for (const k of Object.keys(STRINGS.uk)) {
      expect(STRINGS.uk[k]!.trim(), k).not.toBe("");
      expect(STRINGS.en[k]!.trim(), k).not.toBe("");
      expect(placeholders(STRINGS.en[k]!), k).toBe(placeholders(STRINGS.uk[k]!));
    }
  });
  it("normalizeLang_defaults-to-en_for-null-unknown-empty", () => {
    expect(DEFAULT_LANG).toBe("en");
    for (const v of [null, undefined, "", "de", 5]) expect(normalizeLang(v)).toBe("en");
    expect(normalizeLang("uk")).toBe("uk");
    expect(normalizeLang(" EN ")).toBe("en");
  });
  it("tr_substitutes-args_and-returns-key-when-missing", () => {
    expect(tr("uk", "confirm.hello_name", "Анна")).toBe("Вітаємо, Анна!");
    expect(tr(null, "confirm.hello_name", "Anna")).toBe("Hello, Anna!");
    expect(tr("en", "no.such.key")).toBe("no.such.key");
  });
  it("formatVisitShort_uk-24h_en-12h", () => {
    const d = new Date("2026-10-30T12:30:00Z");
    expect(formatVisitShort(d, KYIV, "uk")).toBe("пт, 30.10 о 14:30");
    expect(formatVisitShort(d, KYIV, "en")).toBe("Fri, Oct 30 at 2:30 PM");
    expect(formatVisitShort(d, KYIV)).toBe("Fri, Oct 30 at 2:30 PM");
  });
  it("polish_is-supported_with-24h-dates_and-suffix-money", () => {
    expect(normalizeLang("pl")).toBe("pl");
    const d = new Date("2026-10-30T12:30:00Z");
    expect(formatVisitShort(d, KYIV, "pl")).toMatch(/^pt, 30\.10 o 14:30$/);
    expect(formatVisitLong(new Date("2026-01-12T12:30:00Z"), KYIV, "pl")).toBe("12 stycznia 2026 o 14:30");
    expect(formatMoney("pl", 900)).toBe("900 ₴");
    expect(tr("pl", "confirm.hello")).not.toBe(tr("en", "confirm.hello"));
    expect(buildReminderText({ service: "Manicure", startsAt: d, timeZone: KYIV, locationName: null, locationAddress: null, lang: "pl" })).toContain("pt, 30.10 o 14:30");
  });
  it("formatVisitLong_localizes-month_and-survives-bad-zone", () => {
    const d = new Date("2026-01-12T12:30:00Z");
    expect(formatVisitLong(d, KYIV, "uk")).toBe("12 січня 2026 р. о 14:30");
    expect(formatVisitLong(d, KYIV, "en")).toBe("January 12, 2026 at 2:30 PM");
    expect(formatVisitLong(d, "Not/AZone", "en")).toContain("12:30 PM");
  });
  it("formatMoney_uk-suffix_en-prefix", () => {
    expect(formatMoney("uk", 900)).toBe("900 ₴");
    expect(formatMoney("en", 900)).toBe("₴900");
    expect(formatMoney("en", 12.5, "грн")).toBe("₴12.5");
    expect(formatMoney("uk", 10, "USD")).toBe("10 USD");
  });
  it("buildReminderText_follows-language", () => {
    const base = { service: "Manicure", startsAt: new Date("2026-10-30T12:30:00Z"), timeZone: KYIV, locationName: "Salon", locationAddress: null };
    expect(buildReminderText({ ...base, lang: null })).toContain("Reminder about your visit: Manicure, Fri, Oct 30 at 2:30 PM.");
    expect(buildReminderText({ ...base, lang: "en" })).toContain("write “Stop”");
    expect(buildReminderText({ ...base, lang: "uk" })).toContain("Нагадуємо про ваш візит");
  });
  it("confirmation_and_review_use-client-language_default-en", async () => {
    const NOW = new Date("2026-01-10T10:00:00Z");
    const mk = (language: string | null): ClientInfo => ({ id: "c1", tenantId: "t1", channel: "telegram", address: "42", marketingConsent: false, name: "Ann", language });
    const appt = { id: "a1", tenantId: "t1", clientId: "c1", startsAt: new Date("2026-01-12T12:30:00Z"), status: "confirmed", reminderOption: "none" } as const;
    const details = { locationName: "Salon", locationAddress: null, serviceName: "Manicure", specialistName: "Olena", timezone: KYIV };
    for (const [lang, hello, review] of [[null, "Hello, Ann!", "Thank you for your visit"], ["uk", "Вітаємо, Ann!", "Дякуємо за візит"]] as const) {
      const t = makeDeps({ now: NOW, appointments: [{ ...appt }, { ...appt, id: "a2", status: "completed" }], clients: [mk(lang)], details });
      await processConfirmation(t.deps, { appointmentId: "a1" });
      await processReviewRequest(t.deps, { appointmentId: "a2" });
      const texts = [...t.messages.values()].map((m) => m.text);
      expect(texts.some((x) => x.startsWith(hello))).toBe(true);
      expect(texts.some((x) => x.includes(review))).toBe(true);
    }
  });
});
