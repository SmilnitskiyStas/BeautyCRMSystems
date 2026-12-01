import { BookingApiError } from "@beauty/booking-core";
import i18n, { tr } from "@/i18n";
import { bookingErrorText } from "@/lib/bookingErrors";

const known = (code: string): boolean => i18n.exists(`shop.errors.${code}`);

/** Текст помилки замовлення за `code` (§33.11) у поточній мові; невідомий код -> загальні тексти помилок запису. 429 завжди з `Retry-After`. */
export function shopErrorText(e: unknown): string {
  if (e instanceof BookingApiError && e.status !== 429 && known(e.code)) return tr(`shop.errors.${e.code}`);
  return bookingErrorText(e);
}

/** Той самий таблиці текст за готовим кодом (для `PayOutcome.errorCode`). */
export const shopCodeText = (code: string): string => (known(code) ? tr(`shop.errors.${code}`) : tr("shop.errors.generic"));

/** 404 product_orders_disabled: розділ ховаємо (§33.2). */
export const isShopDisabled = (e: unknown): boolean => e instanceof BookingApiError && e.status === 404 && e.code === "product_orders_disabled";
