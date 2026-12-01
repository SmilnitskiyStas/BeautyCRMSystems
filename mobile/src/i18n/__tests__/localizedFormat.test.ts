import { BookingApiError } from "@beauty/booking-core";
import i18n, { tr } from "@/i18n";
import { dateOptions, longDate, shortDateLabel, slotLabel } from "@/lib/dates";
import { cancellationLines, formatPrice, formatWhen } from "@/lib/format";
import { bookingErrorText } from "@/lib/bookingErrors";
import { experienceLabel, ratingLabel, reviewDate, reviewsWord } from "@/lib/specialist";
import { shopCodeText, shopErrorText } from "@/features/shop/errors";
import { statusText } from "@/features/shop/status";
import { en } from "@/i18n/en";
import { uk } from "@/i18n/uk";
import type { PublicProductOrder } from "@/api/productOrders";

const t = tr;

describe("форматування англійською (за замовчуванням)", () => {
  beforeEach(() => i18n.changeLanguage("en"));

  it("дати: місяць перед днем, англійські назви", () => {
    expect(longDate("2026-12-04")).toBe("Friday, December 4");
    expect(shortDateLabel("2026-12-04T10:00:00+02:00")).toBe("Fri, December 4");
    expect(formatWhen("2026-12-04T14:30:00+02:00")).toBe("December 4, 14:30");
    expect(slotLabel("2026-11-11T10:00:00+02:00")).toBe("Wed, November 11 · 10:00");
    expect(reviewDate("2026-10-12T08:00:00Z")).toBe("October 12, 2026");
  });

  it("dateOptions: Today/Tomorrow/«Nov 11»", () => {
    const o = dateOptions("UTC", 3, new Date("2026-11-09T10:00:00Z"));
    expect(o.map((x) => x.label)).toEqual(["Today", "Tomorrow", "Nov 11"]);
    expect(o.map((x) => x.weekday)).toEqual(["Mon", "Tue", "Wed"]);
  });

  it("ціни: ₴900, копійки лише коли є", () => {
    expect(formatPrice(900)).toBe("₴900");
    expect(formatPrice(12.5)).toBe("₴12.50");
  });

  it("множина і досвід", () => {
    expect(experienceLabel(1)).toBe("1 year of experience");
    expect(experienceLabel(5)).toBe("5 years of experience");
    expect(ratingLabel(4.8, 1)).toBe("★ 4.8 · 1 review");
    expect(ratingLabel(4.8, 23)).toBe("★ 4.8 · 23 reviews");
    expect(reviewsWord(2)).toBe("reviews");
  });

  it("помилки запису: англійські тексти, 429 з Retry-After", () => {
    expect(bookingErrorText(new BookingApiError(409, "slot_unavailable"))).toBe("This time was just taken. Choose another.");
    expect(bookingErrorText(new BookingApiError(422, "unknown_code"))).toBe("Check the details you entered.");
    expect(bookingErrorText(new BookingApiError(500, "x"))).toBe("Server error. Please try later.");
    expect(bookingErrorText(new BookingApiError(429, "rate_limited", "x", 12))).toContain("12 s");
    expect(bookingErrorText(new TypeError("Network request failed"))).toBe(en.bookingErrors.api_unreachable);
    expect(bookingErrorText(new Error("boom"))).toBe(en.bookingErrorMisc.fallback);
    expect(bookingErrorText(new Error("boom"), "custom")).toBe("custom");
  });

  it("помилки магазину та умови скасування", () => {
    expect(shopErrorText(new BookingApiError(402, "payment_failed"))).toBe("Payment failed. Please try again.");
    expect(shopCodeText("nope")).toBe(en.shop.errors.generic);
    expect(shopErrorText(new BookingApiError(409, "slot_unavailable"))).toBe(en.bookingErrors.slot_unavailable);
    expect(cancellationLines(null, t)).toEqual([en.cancellation.none]);
  });

  it("статус замовлення з ціною й датою", () => {
    const o = { status: "refunded", closeReason: "staff", total: 900, refundAmount: 450 } as unknown as PublicProductOrder;
    expect(statusText(o, t)).toContain("₴450");
    const f = { status: "fulfilled", fulfilledAt: new Date(2026, 11, 4, 10, 15).toISOString() } as unknown as PublicProductOrder;
    expect(statusText(f, t)).toBe("Picked up December 4, 10:15");
  });
});

describe("форматування українською", () => {
  beforeEach(() => i18n.changeLanguage("uk"));

  it("дати, ціни, множина", () => {
    expect(longDate("2026-12-04")).toBe("пʼятниця, 4 грудня");
    expect(formatWhen("2026-12-04T14:30:00+02:00")).toBe("4 грудня, 14:30");
    expect(formatPrice(900)).toBe("900 ₴");
    expect(experienceLabel(2)).toBe("2 роки досвіду");
    expect(reviewDate("2026-10-12T08:00:00Z")).toBe("12 жовтня 2026");
  });

  it("помилки: українські тексти", () => {
    expect(bookingErrorText(new BookingApiError(409, "slot_unavailable"))).toBe(uk.bookingErrors.slot_unavailable);
    expect(shopErrorText(new BookingApiError(402, "payment_failed"))).toBe(uk.shop.errors.payment_failed);
  });

  it("повернення на англійську оновлює ті самі виклики без перезапуску", async () => {
    expect(formatPrice(900)).toBe("900 ₴");
    await i18n.changeLanguage("en");
    expect(formatPrice(900)).toBe("₴900");
  });
});

describe("тексти помилок core покриті в обох мовах", () => {
  it("кожен код має переклад en і uk", () => {
    expect(Object.keys(en.bookingErrors).sort()).toEqual(Object.keys(uk.bookingErrors).sort());
    expect(Object.keys(en.shop.errors).sort()).toEqual(Object.keys(uk.shop.errors).sort());
  });
});
