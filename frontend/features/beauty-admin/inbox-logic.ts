import { createFormatter, type Formatter } from "@/lib/i18n/format";
import type { KeyOf, Translator } from "@/lib/i18n/types";
import { ukT } from "@/lib/i18n/uk";
import { instantToLocal } from "../beauty-shared/zone-time";
import { maskCouponCodes } from "./marketing/logic";
import type { ChannelTextLimit, ConversationMessage, ConversationSummary } from "./types";
import type { Tone } from "./components/ui";

type T = Translator<"inbox">;
/** Значення за замовчуванням для тестів і чистої логіки; компоненти передають свої `useT`/`useFormat`. */
const UK_T: T = ukT("inbox");
const UK_F = createFormatter({ locale: "uk" });
const lookup = (t: T, key: string, fallback: KeyOf<"inbox">): string => t(t.has(key) ? (key as KeyOf<"inbox">) : fallback);

/** Ліміт довжини відповіді менеджера (§22.6.5): 1..3500 кодових точок. */
export const MAX_REPLY = 3500;
export const replyLength = (text: string): number => [...text.trim()].length;
/**
 * Лічильник відповіді: глобальний ліміт у кодових точках плюс `textLimit` каналу (§36.7).
 * Показуємо той, що жорсткіший (або порушений).
 */
export function measureReply(text: string, limit?: ChannelTextLimit): { used: number; max: number; bytes: boolean; tooLong: boolean } {
  const body = text.trim();
  const points = replyLength(body);
  const global = { used: points, max: MAX_REPLY, bytes: false, tooLong: points > MAX_REPLY };
  if (!limit) return global;
  const bytes = limit.unit === "utf8_bytes";
  const used = bytes ? new TextEncoder().encode(body).length : body.length;
  const over = used > limit.max;
  return over || limit.max < MAX_REPLY ? { used, max: limit.max, bytes, tooLong: over || global.tooLong } : global;
}

/** §36.7: «залишилось N год», коли до кінця вікна відповіді менше 3 год; інакше `null`. */
export function replyWindowHint(endsAt: string | undefined, now: number, t: T = UK_T): string | null {
  const left = endsAt ? Date.parse(endsAt) - now : NaN;
  if (!(left > 0 && left < 3 * 3_600_000)) return null;
  const hours = Math.floor(left / 3_600_000);
  return hours > 0 ? t("window.hours", { hours }) : t("window.lessThanHour");
}

const CHANNEL_LABEL: Record<string, string> = {
  telegram: "Telegram",
  instagram: "Instagram",
  facebook: "Facebook Messenger",
  whatsapp: "WhatsApp",
  viber: "Viber",
  email: "Email",
};
export const channelLabel = (type: string, t: T = UK_T): string => (type === "widget" ? t("channel.widget") : (CHANNEL_LABEL[type] ?? type));
/** §36.1 `aiAssistant`: з можливостей каналу, а без них за таблицею (лише Telegram). */
export const supportsAi = (type: string, capabilities?: { aiAssistant?: boolean }): boolean => capabilities?.aiAssistant ?? type === "telegram";

/** Канали фільтра inbox (значення `channelType` = тип каналу в БД). */
export const INBOX_CHANNEL_FILTERS = ["telegram", "instagram", "facebook", "whatsapp", "viber"];

/** Керівні символи, крім `\n` (бракує серверу): блокуємо до відправки. */
const CONTROL = /[\x00-\x09\x0b-\x1f\x7f]/;
export const hasControlChars = (text: string): boolean => CONTROL.test(text);

export const handoffReasonLabel = (code?: string, t: T = UK_T) => (code ? lookup(t, `handoff.${code}`, "handoff.other") : "");

/** Помилки доставки (§22.5): лише код, без тексту. */
export const failureLabel = (code?: string, t: T = UK_T) => lookup(t, `failure.${code}`, "failure.unknown");

/** Локальна дата-час `YYYY-MM-DDTHH:mm` у зоні закладу (без зони - зона браузера). */
export const localOf = (iso: string, timezone?: string): string => instantToLocal(iso, timezone);
export const clockOf = (iso: string, timezone?: string): string => localOf(iso, timezone).slice(11, 16);
/** «14:05» для сьогодні, «5 жовт., 14:05» для інших днів. */
export function stamp(iso: string, timezone?: string, now: Date = new Date(), f: Formatter = UK_F): string {
  const local = localOf(iso, timezone);
  const today = localOf(now.toISOString(), timezone).slice(0, 10);
  return local.slice(0, 10) === today ? local.slice(11, 16) : f.dateTime(local);
}
/** Заголовок дня в розмові. */
export function dayHeading(iso: string, timezone?: string, now: Date = new Date(), t: T = UK_T, f: Formatter = UK_F): string {
  const day = localOf(iso, timezone).slice(0, 10);
  const today = localOf(now.toISOString(), timezone).slice(0, 10);
  if (day === today) return t("day.today");
  const yesterday = localOf(new Date(now.getTime() - 86_400_000).toISOString(), timezone).slice(0, 10);
  return day === yesterday ? t("day.yesterday") : f.shortDate(day);
}

export type InboxPeriod = "all" | "today" | "yesterday" | "7d" | "30d";
export const INBOX_PERIODS: InboxPeriod[] = ["all", "today", "yesterday", "7d", "30d"];

/** Чи потрапляє `lastMessageAt` у період за календарними днями зони закладу (7 днів = сьогодні + 6 попередніх). */
export function inPeriod(iso: string, period: InboxPeriod, timezone?: string, now: Date = new Date()): boolean {
  if (period === "all") return true;
  const dayOf = (d: Date) => localOf(d.toISOString(), timezone).slice(0, 10);
  const day = localOf(iso, timezone).slice(0, 10);
  const back = (n: number) => dayOf(new Date(now.getTime() - n * 86_400_000));
  if (period === "today") return day === dayOf(now);
  if (period === "yesterday") return day === back(1);
  const from = back(period === "7d" ? 6 : 29);
  return day >= from && day <= dayOf(now);
}

/**
 * «Опрацьована»: у списку немає окремого маркера (resolve лише знімає `awaitingStaffSince`, див. §22), тому
 * клієнтський проксі - розмова більше не очікує персоналу.
 */
export const isHandled = (c: Pick<ConversationSummary, "awaitingStaffSince">): boolean => !c.awaitingStaffSince;

export interface AiStateView {
  tone: Tone;
  label: string;
  /** Додатковий рядок («Пауза до 02:00»). */
  extra?: string;
}

/** Стан ШІ (§22.11): «ШІ відповідає» / «Передано адміністратору {час}, причина» / «Пауза до {час}» / «ШІ не втручається до «Повернути ШІ»». */
export function aiStateView(c: Pick<ConversationSummary, "aiState" | "handoffReason" | "aiPausedUntil" | "awaitingStaffSince">, timezone?: string, now?: Date, ai = true, t: T = UK_T, f: Formatter = UK_F): AiStateView {
  const at = (iso: string) => stamp(iso, timezone, now, f);
  // Канал без ШІ (§36.6): `ai_state` не змінюється й нічого не означає.
  if (!ai) {
    return c.awaitingStaffSince ? { tone: "wait", label: t("state.waitingSince", { time: at(c.awaitingStaffSince) }) } : { tone: "neutral", label: t("state.noAi") };
  }
  if (c.aiState !== "handoff") {
    return c.awaitingStaffSince
      ? { tone: "wait", label: t("state.waitingSince", { time: at(c.awaitingStaffSince) }), extra: t("state.aiOnNew") }
      : { tone: "ok", label: t("state.aiActive") };
  }
  const reason = handoffReasonLabel(c.handoffReason, t);
  if (c.awaitingStaffSince) {
    const time = at(c.awaitingStaffSince);
    return {
      tone: "wait",
      label: reason ? t("state.handedOffReason", { time, reason }) : t("state.handedOff", { time }),
      extra: c.aiPausedUntil ? t("state.pausedUntil", { time: at(c.aiPausedUntil) }) : t("state.aiOff"),
    };
  }
  if (c.aiPausedUntil) return { tone: "now", label: t("state.pausedUntil", { time: at(c.aiPausedUntil) }), ...(reason ? { extra: reason } : {}) };
  return { tone: "neutral", label: t("state.aiOff"), ...(reason ? { extra: reason } : {}) };
}

export function senderOf(m: ConversationMessage, t: T = UK_T): string {
  return m.senderType === "staff" && m.senderUser?.name ? m.senderUser.name : lookup(t, `sender.${m.senderType}`, "sender.system");
}

export const replyBlockedText = (reason: string | undefined, t: T = UK_T): string => lookup(t, `blocked.${reason}`, "blocked.unknown");

/** Префікс тіла `callback`-повідомлення на сервері (§23.10): `"[кнопка] {підпис}"`. */
const CALLBACK_PREFIX = "[кнопка]"; // eslint-disable-line no-restricted-syntax
const MAX_BUTTONS = 10;
const MAX_LABEL = 64;

/** Підпис натиснутої кнопки: з `pressedLabel`, інакше з префікса `body`; сирий callback не показуємо ніколи. */
export function pressedLabelOf(m: Pick<ConversationMessage, "kind" | "body" | "pressedLabel">): string | null {
  if (m.kind !== "callback") return null;
  const label = (m.pressedLabel ?? (m.body.startsWith(CALLBACK_PREFIX) ? m.body.slice(CALLBACK_PREFIX.length) : "")).trim();
  return [...label].slice(0, MAX_LABEL).join("");
}

/** «Клієнт натиснув: {підпис}» (без підпису - «Клієнт натиснув кнопку»). */
export function pressedText(m: Pick<ConversationMessage, "kind" | "body" | "pressedLabel">, t: T = UK_T): string | null {
  const label = pressedLabelOf(m);
  if (label === null) return null;
  return label ? t("chip.pressed", { label }) : t("chip.pressedButton");
}

/** Підписи кнопок вихідного повідомлення: лише непорожні рядки, до 10 штук. */
export function buttonLabels(m: Pick<ConversationMessage, "buttons">): string[] {
  if (!Array.isArray(m.buttons)) return [];
  return m.buttons
    .filter((b): b is string => typeof b === "string" && b.trim() !== "")
    .slice(0, MAX_BUTTONS)
    .map((b) => [...b.trim()].slice(0, MAX_LABEL).join(""));
}

/** Службові тіла §25.4/§25.5.2: номера в повідомленні немає ні в якому вигляді. */
export const CONTACT_BODY = "[контакт]"; // eslint-disable-line no-restricted-syntax
export const NUMBER_BODY = "[номер телефону]"; // eslint-disable-line no-restricted-syntax
/** §28.9: тіло `kind=location`; координат у повідомленні немає. */
export const LOCATION_BODY = "[локація]"; // eslint-disable-line no-restricted-syntax

/**
 * Подія «клієнт поділився номером» (§25.8): чип замість тіла. Для `kind=contact` тіло НЕ показується ніколи; сам номер
 * у повідомленні відсутній за контрактом (є лише в картці клієнта й «Дзвінках»).
 */
export function contactChip(m: Pick<ConversationMessage, "kind" | "body" | "contactVerdict">, t: T = UK_T): string | null {
  if (m.kind === "contact") {
    if (m.contactVerdict === "own") return t("chip.ownContact");
    if (m.contactVerdict === "foreign") return t("chip.foreignContact");
    if (m.contactVerdict === "invalid") return t("chip.invalidNumber");
    return t("chip.contact");
  }
  // §28.9: `kind=location`, тіло `[локація]`, координат у повідомленні немає - показуємо лише факт.
  if (m.kind === "location" || m.body === LOCATION_BODY) return t("chip.location");
  return m.body === NUMBER_BODY ? t("chip.number") : null;
}

/** §26.9.3: тіло вхідного повідомлення з кодом купона замінюється сервером - самого коду в історії немає. */
export const COUPON_BODY = "[код купона]"; // eslint-disable-line no-restricted-syntax

/** Шаблонні підписи подій згоди/купона за підписом натиснутої кнопки (без кодів і ПД); `null` - звичайна кнопка. */
export function marketingChipForLabel(label: string, t: T = UK_T): string | null {
  const l = label.toLowerCase();
  // Тексти кнопок бота (їх бачить клієнт): це дані для зіставлення, а не UI-рядки.
  /* eslint-disable no-restricted-syntax */
  if (l.includes("записатися зі знижкою")) return t("chip.bookDiscount");
  if (l.includes("не надсилати")) return t("chip.unsubscribed");
  if (l.includes("повна інформація")) return t("chip.optFull");
  if (l.includes("лише акції")) return t("chip.optPromos");
  /* eslint-enable no-restricted-syntax */
  return null;
}

/** Подія згоди/купона (§26.12): чип замість тіла. */
export function marketingChip(m: Pick<ConversationMessage, "kind" | "body" | "pressedLabel">, t: T = UK_T): string | null {
  if (m.body === COUPON_BODY) return t("chip.code");
  const label = pressedLabelOf(m);
  return label ? marketingChipForLabel(label, t) : null;
}

/** Превʼю - подія, а не репліка: без префікса відправника. */
export const isCallbackPreview = (preview: string): boolean => preview.startsWith(CALLBACK_PREFIX) || preview === CONTACT_BODY || preview === NUMBER_BODY || preview === COUPON_BODY || preview === LOCATION_BODY;

/** Превʼю в списку розмов: callback `[кнопка] X` -> «Клієнт натиснув: X»; `[контакт]`/`[номер телефону]` -> подія. */
export function previewText(preview: string, t: T = UK_T): string {
  if (preview === CONTACT_BODY) return t("chip.contact");
  if (preview === NUMBER_BODY) return t("chip.number");
  if (preview === COUPON_BODY) return t("chip.code");
  if (preview === LOCATION_BODY) return t("chip.location");
  if (preview.startsWith(CALLBACK_PREFIX)) {
    const label = pressedLabelOf({ kind: "callback", body: preview });
    return (label ? marketingChipForLabel(label, t) : null) ?? pressedText({ kind: "callback", body: preview }, t) ?? preview;
  }
  return maskCouponCodes(preview);
}

/** Маска для зчитувачів з екрана: «Телефон приховано, закінчується на 33». */
export function maskLabel(masked: string, t: T = UK_T): string {
  const tail = masked.replace(/\D/g, "");
  return tail ? t("phone.hiddenEnding", { tail }) : t("phone.hidden");
}
