import { BeautyApiError } from "@/features/beauty-auth/errors";
import { INTL_LOCALE, type Locale } from "@/lib/i18n/config";
import type { KeyOf, Translator } from "@/lib/i18n/types";
import type { AiCatalogModel, AiMode, AiRoleStatus } from "../types";

type T = Translator<"aiSettings">;
const lookup = (t: T, key: string, fallback: KeyOf<"aiSettings">, values?: Record<string, string>): string => t(t.has(key) ? (key as KeyOf<"aiSettings">) : fallback, values);

export const MODES: AiMode[] = ["suggest", "confirm", "auto"];

/** Місяць, що настає після поточного (UTC): «до 1 листопада». */
export function nextMonthLabel(locale: Locale, now = new Date()): string {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { day: "numeric", month: "long", timeZone: "UTC" }).format(first);
}

/** Текст стану сценарію за `status.{role}.reason` (§20.3, §20.9). */
export function statusReasonText(reason: string | undefined, t: T, locale: Locale, providerLabel?: string, now = new Date()): string {
  return lookup(t, `reason.${reason}`, "reason.unknown", { provider: providerLabel ?? t("providerFallback"), date: nextMonthLabel(locale, now) });
}

/** Загальний стан (за `status.chat`). */
export function overallStatusText(s: AiRoleStatus, t: T, locale: Locale, now = new Date()): string {
  if (s.state === "ready") return t("overall.ready");
  if (s.reason === "own_key_missing") return t("overall.noKey");
  return t("overall.off", { reason: statusReasonText(s.reason, t, locale, undefined, now) });
}

export const testReasonText = (reason: string | undefined, t: T) => lookup(t, `test.${reason}`, "test.unknown");

const trim = (n: number) => Number(n.toFixed(2)).toString().replace(".", ",");

/** «≈ $0,8 / 1M вхідних · $4 / 1M вихідних токенів, ціни на 24.10.2026» або «Ціну не вказано». Ціни лише з каталогу API. */
export function priceText(m: Pick<AiCatalogModel, "inputPricePerMTok" | "outputPricePerMTok" | "currency" | "priceUpdatedAt">, t: T): string {
  if (m.inputPricePerMTok === null || m.outputPricePerMTok === null) return t("price.none");
  const amount = (n: number) => (m.currency === "USD" ? `$${trim(n)}` : `${trim(n)} ${m.currency}`);
  const values = { input: amount(m.inputPricePerMTok), output: amount(m.outputPricePerMTok) };
  return m.priceUpdatedAt ? t("price.lineDated", { ...values, date: dmy(m.priceUpdatedAt) }) : t("price.line", values);
}

/** `2026-10-24T…` -> `24.10.2026` (UTC-дата з рядка, без зсувів зони). */
export function dmy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** `2026-10-01` -> «жовтні 2026». */
export function monthIn(iso: string, t: T): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m ? t("monthIn", { month: `m${Number(m[2])}`, year: m[1] }) : iso;
}

/** Текст помилки для UI. Тіло відповіді сервера не показуємо; 429 - з очікуванням, якщо його повідомлено. */
export function aiErrorText(e: unknown, t: T, errorText: (e: unknown, fallback: string) => string, fallback?: string): string {
  if (e instanceof BeautyApiError && e.status === 429) {
    const base = t(e.code === "ai_quota_exceeded" ? "error.quota" : "error.tooMany");
    return e.retryAfterSeconds ? t("error.retryMinutes", { base, minutes: Math.ceil(e.retryAfterSeconds / 60) }) : t("error.retryLater", { base });
  }
  return errorText(e, fallback ?? t("error.failed"));
}

export const errorCode = (e: unknown) => (e instanceof BeautyApiError ? e.code : "");
