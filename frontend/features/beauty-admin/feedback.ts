import ukLegal from "@/messages/uk/legal.json";
import type { Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { FeedbackInput, FeedbackSeverity, FeedbackType } from "./types";

/** Межі тексту заявки збігаються з бекендом (§27.9): 10..2000 символів після обрізання пробілів. */
export const FEEDBACK_MIN = 10;
export const FEEDBACK_MAX = 2000;
const PAGE_URL_MAX = 500;

export const FEEDBACK_TYPES: FeedbackType[] = ["cooperation", "improvement", "bug"];

export const FEEDBACK_SEVERITIES: FeedbackSeverity[] = ["low", "normal", "high", "critical"];

export const DEFAULT_SEVERITY: FeedbackSeverity = "normal";

/**
 * ПЛЕЙСХОЛДЕР (Q8, human gate): фінальний юридичний текст про передачу даних провайдеру надасть власник.
 * Маркер `[ПЛЕЙСХОЛДЕР Q8]` лишається в тексті, доки його не замінено; тест стежить, щоб маркер не загубився непомітно.
 */
export const FEEDBACK_DATA_NOTICE_MARKER: string = ukLegal.feedback.marker;
export const FEEDBACK_DATA_NOTICE = ukT("legal")("feedback.dataNotice", { marker: FEEDBACK_DATA_NOTICE_MARKER });

const FORBIDDEN_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

/** Довжина в символах Unicode (як `char_length` на сервері), а не в UTF-16 одиницях. */
export const messageLength = (raw: string): number => Array.from(raw.trim()).length;

export type FeedbackFormErrors = { message?: string };

export function validateFeedbackMessage(raw: string, t: Translator<"shell"> = ukT("shell")): string | undefined {
  const n = messageLength(raw);
  if (n < FEEDBACK_MIN) return t("feedback.tooShort", { min: String(FEEDBACK_MIN) });
  if (n > FEEDBACK_MAX) return t("feedback.tooLong", { max: String(FEEDBACK_MAX), count: String(n) });
  if (FORBIDDEN_CONTROL.test(raw)) return t("feedback.control");
  return undefined;
}

/**
 * `pageUrl` за §27.9: лише шлях без query і фрагмента. Якщо значення не пройде серверну перевірку,
 * краще не слати нічого (поле необов'язкове), ніж отримати 422 через службовий параметр.
 */
export function pageUrlFrom(pathname: string | null | undefined): string | undefined {
  if (!pathname) return undefined;
  const path = pathname.split(/[?#]/, 1)[0];
  if (!path.startsWith("/") || path.startsWith("//") || path.length > PAGE_URL_MAX) return undefined;
  if (!/^[A-Za-z0-9/\-_.~%!$&'()*+,;=:@]+$/.test(path)) return undefined;
  return path;
}

export function buildFeedbackInput(v: { type: FeedbackType; severity: FeedbackSeverity; message: string }, pathname: string | null | undefined): FeedbackInput {
  const pageUrl = pageUrlFrom(pathname);
  return {
    type: v.type,
    // Критичність має сенс лише для «Не працює»; для решти типів сервер очікує `normal`.
    severity: v.type === "bug" ? v.severity : DEFAULT_SEVERITY,
    message: v.message.trim(),
    ...(pageUrl ? { pageUrl } : {}),
  };
}
