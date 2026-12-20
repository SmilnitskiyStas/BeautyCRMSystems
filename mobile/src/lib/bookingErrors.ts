import { BookingApiError } from "@beauty/booking-core";
import i18n, { tr } from "@/i18n";

/**
 * Локалізований аналог `humanizeBookingError` з core (core україномовний і спільний із вебом, тут його не чіпаємо).
 * Логіка збігається: 429 -> «зачекайте» (з `Retry-After`), код -> статус -> 5xx -> fallback; `TypeError` -> сервер недоступний.
 */
function rateLimited(e: BookingApiError): string {
  const s = e.retryAfterSeconds;
  if (!s) return tr("bookingErrorMisc.rateLimited");
  return s <= 90 ? tr("bookingErrorMisc.rateLimitedIn", { s }) : tr("bookingErrorMisc.rateLimitedLater");
}

const byCode = (code: string): string | undefined => (i18n.exists(`bookingErrors.${code}`) ? tr(`bookingErrors.${code}`) : undefined);
const byStatus = (status: number): string | undefined =>
  i18n.exists(`bookingErrorsByStatus.${status}`) ? tr(`bookingErrorsByStatus.${status}`) : undefined;

export function bookingErrorText(e: unknown, fallback: string = tr("bookingErrorMisc.fallback")): string {
  if (e instanceof BookingApiError) {
    if (e.status === 429 || e.code === "rate_limited") return rateLimited(e);
    return byCode(e.code) ?? byStatus(e.status) ?? (e.status >= 500 ? tr("bookingErrorMisc.server") : fallback);
  }
  if (e instanceof TypeError) return tr("bookingErrors.api_unreachable");
  return fallback;
}
