import type { Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { CancelledBy } from "./types";

/**
 * «Скасував: клієнт | адміністратор (Ім'я) | система». Ім'я показуємо лише для staff і лише якщо API його віддав
 * (клієнтам/системі імені немає; не-керівникам backend його не надсилає).
 */
export function cancelledByLabel(by: CancelledBy | undefined, t: Translator<"calendar"> = ukT("calendar")): string {
  if (!by) return t("cancelledBy.none");
  if (by.type === "client") return t("cancelledBy.client");
  if (by.type === "system") return t("cancelledBy.system");
  const name = by.name?.trim();
  return name ? t("cancelledBy.staffNamed", { name }) : t("cancelledBy.staff");
}

/** Коротка форма для блоку календаря: без імені. */
export const cancelledByShort = (by: CancelledBy | undefined, t?: Translator<"calendar">) =>
  cancelledByLabel(by && { ...by, name: undefined }, t);

export const MAX_CANCEL_REASON = 300;

/** Причина, яку backend записує при скасуванні клієнтом у чаті (§23.7): це дані протоколу, не текст UI. */
// eslint-disable-next-line no-restricted-syntax
export const CLIENT_TG_REASON = "Скасовано клієнтом у Telegram";

/** Скасовано клієнтом у Telegram: `cancelled_by_type=client` + стандартна причина (або джерело Telegram). */
export const isClientTelegramCancel = (a: { cancelledBy?: CancelledBy; cancelReason?: string }): boolean =>
  a.cancelledBy?.type === "client" && a.cancelReason?.trim() === CLIENT_TG_REASON;
