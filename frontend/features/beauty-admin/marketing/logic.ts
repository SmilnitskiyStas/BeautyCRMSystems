import { BeautyApiError, humanizeError } from "@/features/beauty-auth/errors";
import type { Translator } from "@/lib/i18n";
import { money as formatMoney, type FormatContext } from "@/lib/i18n/format";
import { ukT } from "@/lib/i18n/uk";
import { int, money, serializeCsv, text, type CsvCell, type CsvFile } from "../analytics/csv";
import type {
  CampaignDto,
  CampaignStats,
  CampaignStatus,
  CampaignType,
  ConsentEvent,
  CouponMode,
  CouponSummary,
  ExcludedCounts,
  Segment,
  SegmentKind,
} from "./types";

/** Вікно відправки V1 (§26.2): константа, налаштувань tenant немає. */
export const SEND_WINDOW = { from: "09:00", to: "20:00" } as const;
export const TEMPLATE_MAX = 1000;
export const NAME_MAX = 200;
export const MAX_SCHEDULE_DAYS = 30;
export const MAX_RECIPIENTS = 5000;
export const BASIS_NOTE_MAX = 200;

// ---------- підписи ----------

export const STATUS_TONE: Record<CampaignStatus, "neutral" | "wait" | "now" | "ok"> = {
  draft: "neutral",
  scheduled: "wait",
  sending: "now",
  done: "ok",
  cancelled: "neutral",
};
export const CAMPAIGN_STATUSES: CampaignStatus[] = ["draft", "scheduled", "sending", "done", "cancelled"];
export const SEGMENT_KINDS: SegmentKind[] = ["lapsed", "frequent", "new", "all_consented"];
export const EXCLUDED_KEYS: (keyof ExcludedCounts)[] = ["noTelegram", "unsubscribed", "noConsent", "levelMismatch", "frequency"];

// ---------- шаблон ----------

export interface PlaceholderDef {
  token: "name" | "discount" | "service" | "valid_from" | "valid_to" | "code";
  /** Лише для кампаній `promo`. */
  promoOnly: boolean;
  /** Потребує купона. */
  needsCoupon: boolean;
}

export const PLACEHOLDERS: PlaceholderDef[] = [
  { token: "name", promoOnly: false, needsCoupon: false },
  { token: "discount", promoOnly: true, needsCoupon: false },
  { token: "service", promoOnly: true, needsCoupon: false },
  { token: "valid_from", promoOnly: true, needsCoupon: false },
  { token: "valid_to", promoOnly: true, needsCoupon: false },
  { token: "code", promoOnly: false, needsCoupon: true },
];

const CONTROL = /[\x00-\x09\x0b-\x1f\x7f]/;

/** Підстановка доступна: `{code}` - лише з купоном, `{discount|service|valid_*}` - лише в акції. */
export function placeholderAllowed(p: PlaceholderDef, type: CampaignType, couponRequired: boolean): boolean {
  if (p.promoOnly && type !== "promo") return false;
  if (p.needsCoupon && !couponRequired) return false;
  return true;
}

export function usedPlaceholders(template: string): string[] {
  return [...template.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
}

/** Дзеркало серверної валідації `invalid_template` (§26.7): повертає текст помилки або `null`. */
export function validateTemplate(template: string, o: { type: CampaignType; couponMode: CouponMode }, t: Translator<"campaigns"> = ukT("campaigns")): string | null {
  if (template.trim().length === 0) return t("validation.templateEmpty");
  if ([...template].length > TEMPLATE_MAX) return t("validation.templateLong", { max: TEMPLATE_MAX });
  if (CONTROL.test(template)) return t("validation.templateControl");
  for (const name of usedPlaceholders(template)) {
    const def = PLACEHOLDERS.find((p) => p.token === name);
    const token = `{${name}}`;
    if (!def) return t("validation.placeholderUnknown", { token, available: PLACEHOLDERS.map((p) => `{${p.token}}`).join(", ") });
    if (def.promoOnly && o.type !== "promo") return t("validation.placeholderPromoOnly", { token });
    if (def.needsCoupon && o.couponMode === "none") return t("validation.placeholderNeedsCoupon", { token });
  }
  return null;
}

export function validateName(name: string, t: Translator<"campaigns"> = ukT("campaigns")): string | null {
  const n = name.trim();
  if (n.length === 0) return t("validation.nameRequired");
  if ([...n].length > NAME_MAX) return t("validation.nameLong", { max: NAME_MAX });
  return null;
}

export function validateSegment(s: Segment, t: Translator<"campaigns"> = ukT("campaigns")): string | null {
  const range = (v: number | undefined, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  if (s.kind === "lapsed" && !range(s.days, 1, 730)) return t("validation.lapsedDays");
  if (s.kind === "frequent") {
    if (!range(s.minVisits, 1, 100)) return t("validation.minVisits");
    if (!range(s.periodDays, 1, 730)) return t("validation.periodDays");
  }
  return null;
}

/** Нормалізація сегмента: поза своїм видом параметри не передаються (CHECK-и §26.3). */
export function normalizeSegment(s: Segment): Segment {
  switch (s.kind) {
    case "lapsed":
      return { kind: "lapsed", days: s.days, ...(s.serviceId ? { serviceId: s.serviceId } : {}) };
    case "frequent":
      return { kind: "frequent", minVisits: s.minVisits, periodDays: s.periodDays };
    default:
      return { kind: s.kind };
  }
}

// Тексти повідомлення клієнту - у `client-texts.ts` (не локалізуються мовою адмінки).
export * from "./client-texts";

/** `dd.MM.yyyy` у зоні; кінець діапазону виключний, тож для `valid_to` передайте `exclusiveEnd`. */
export function dmy(iso: string, timeZone?: string, exclusiveEnd = false): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(exclusiveEnd ? t - 1000 : t);
  const parts = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", ...(timeZone ? { timeZone } : {}) }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")}`;
}

// ---------- купони ----------

export const SHARED_CODE_RE = /^[A-Za-z0-9]{4,20}$/;

export function sharedCodeError(code: string, t: Translator<"promos"> = ukT("promos")): string | null {
  return SHARED_CODE_RE.test(code.trim()) ? null : t("validation.code");
}

/** Нормалізація §26.6 для порівняння на клієнті (не для відправки): регістр, пробіли, дефіси, O→0, I/L→1. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}

/** `•••••-••K7M`: повного коду немає, лише останні 3 символи. */
export const hintLabel = (hint: string) => `•••••-••${hint}`;

export function maxUsesError(v: string, t: Translator<"promos"> = ukT("promos")): string | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? null : t("validation.maxUses");
}

// ---------- розклад ----------

/** Повертає текст помилки або `null`; `iso` порожній = «зараз». */
export function scheduleError(iso: string | undefined, nowMs: number, t: Translator<"campaigns"> = ukT("campaigns")): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return t("validation.scheduleRequired");
  if (at < nowMs - 5 * 60_000) return t("validation.schedulePast");
  if (at > nowMs + MAX_SCHEDULE_DAYS * 86_400_000) return t("validation.scheduleFar", { days: MAX_SCHEDULE_DAYS });
  return null;
}

// ---------- помилки ----------

export const isMarketingDisabled = (e: unknown): boolean =>
  e instanceof BeautyApiError && (e.code === "marketing_disabled" || e.code === "module_disabled");

/** Коди, що збігаються із загальними (inbox тощо), але в маркетингу мають інший зміст. */
const OWN_CODES = ["idempotency_key_required", "idempotency_conflict", "channel_unsupported"] as const;

/** Решта помилок - загальний переклад (`useErrorText().error`; без React - `humanizeError`). */
type CommonError = (e: unknown, fallback: string) => string;

/** Тексти маркетингових помилок; серверне `message` не показуємо. */
export function humanizeMarketingError(e: unknown, fallback?: string, t: Translator<"promos"> = ukT("promos"), common: CommonError = humanizeError): string {
  if (e instanceof BeautyApiError) {
    if (e.status === 429 || e.code === "rate_limited") {
      const s = e.retryAfterSeconds;
      return s && s <= 90 ? t("errors.rateLimitedSeconds", { seconds: s }) : t("errors.rateLimited");
    }
    if (e.code === "forbidden_role") return t("errors.forbidden");
    const own = OWN_CODES.find((c) => c === e.code);
    if (own) return t(`errors.${own}`);
  }
  return common(e, fallback ?? t("errors.generic"));
}

// ---------- журнал згоди ----------

export function consentEventLine(ev: ConsentEvent, t: Translator<"legal"> = ukT("legal")): string {
  const to = t(`consent.levelShort.${ev.levelTo}`);
  const from = ev.levelFrom ? t(`consent.levelShort.${ev.levelFrom}`) : t("consent.eventNotChosen");
  const admin = ev.actor?.name ? t("consent.eventAdminNamed", { name: ev.actor.name }) : t("consent.eventAdmin");
  const who = ev.source === "admin" ? admin : ev.source === "stop" ? t("consent.eventStop") : t("consent.eventClient");
  const basis = ev.basis ? t("consent.eventBasis", { basis: t(`consent.basisInline.${ev.basis}`) }) : "";
  return `${from} → ${to} (${who}${basis})`;
}

// ---------- CSV статистики ----------

/** Знак валюти для заголовка колонки. */
export const currencySign = (ctx: FormatContext) => formatMoney(ctx, 0).replace("0", "").trim();

/** Коди пропуску з сервера; тексти про згоду живуть у `legal`. */
const SKIP_CODES = ["campaign_cancelled", "client_deleted", "no_channel", "offer_expired", "frequency", "bot_blocked", "chat_not_found", "channel_inactive", "token_missing", "send_failed"] as const;
const CONSENT_SKIP_CODES = ["no_consent", "unsubscribed", "level_mismatch", "consent_withdrawn"] as const;

export function skipLabel(code: string, t: Translator<"campaigns"> = ukT("campaigns"), legal: Translator<"legal"> = ukT("legal")): string {
  const consent = CONSENT_SKIP_CODES.find((c) => c === code);
  if (consent) return legal(`skip.${consent}`);
  return t(`skip.${SKIP_CODES.find((c) => c === code) ?? "other"}`);
}

/**
 * CSV статистики кампанії: лише агрегати й назва (захист від CSV-injection через `text`). Імен, id, кодів купонів,
 * хешів і GUID у файлі немає.
 */
export function campaignStatsCsv(
  c: Pick<CampaignDto, "name" | "status">,
  s: CampaignStats,
  coupons?: CouponSummary | null,
  i18n: { t: Translator<"campaigns">; legal: Translator<"legal">; currency: string } = {
    t: ukT("campaigns"),
    legal: ukT("legal"),
    currency: currencySign({ locale: "uk", currency: "UAH" }),
  },
): CsvFile {
  const { t, legal, currency } = i18n;
  const rows: CsvCell[][] = [
    [text(t("csv.campaign")), text(c.name)],
    [text(t("csv.status")), text(t(`status.${c.status}`))],
    [text(t("csv.recipients")), int(s.recipients)],
    [text(t("csv.sent")), int(s.byStatus.sent)],
    [text(t("csv.pending")), int(s.byStatus.pending + s.byStatus.queued)],
    [text(t("csv.failed")), int(s.byStatus.failed)],
    [text(t("csv.failedBlocked")), int(s.failed.botBlocked)],
    [text(t("csv.failedChat")), int(s.failed.chatNotFound)],
    [text(t("csv.failedOther")), int(s.failed.other)],
    [text(t("csv.skipped")), int(s.byStatus.skipped)],
    ...Object.entries(s.skipped).map(([k, v]): CsvCell[] => [text(skipLabel(k, t, legal)), int(v)]),
    [text(t("csv.clicks")), int(s.clicks)],
    [text(t("csv.bookings")), int(s.bookings)],
    [text(t("csv.bookingsWithCoupon")), int(s.bookingsWithCoupon)],
    [text(t("csv.redemptions")), int(s.couponRedemptionsActive)],
    [text(t("csv.revenue", { currency })), money(s.revenue)],
    [text(t("csv.unsubscribed")), int(s.unsubscribedAfter)],
    [text(t("csv.viewed")), text(t("csv.viewedNa"))],
    ...(coupons
      ? [
          [text(t("csv.issued")), int(coupons.issued)],
          [text(t("csv.redeemed")), int(coupons.redeemedActive)],
          [text(t("csv.released")), int(coupons.released)],
          [text(t("csv.revoked")), int(coupons.revoked)],
        ]
      : []),
  ];
  return { fileName: "beauty-campaign-stats.csv", content: serializeCsv([t("csv.metric"), t("csv.value")], rows) };
}

// ---------- ПД/коди в UI (inbox) ----------

const keepLast3 = (token: string): string => {
  const chars = [...token];
  let seen = 0;
  // Маскуємо все, крім трьох останніх буквено-цифрових символів; дефіси лишаємо.
  return chars
    .reverse()
    .map((ch) => {
      if (ch === "-") return ch;
      seen += 1;
      return seen <= 3 ? ch : "•";
    })
    .reverse()
    .join("");
};

/**
 * Маскує коди купонів у тексті повідомлення: після слова «код» (`Ваш код: ABCDE-FGHJK`, `напишіть сюди код AUTUMN15`) і персональний
 * формат `XXXXX-XXXXX` (Crockford). Лишаються останні 3 символи. Повний код у DOM після відправки не потрапляє.
 */
export function maskCouponCodes(textIn: string): string {
  return textIn
    .replace(/(код[:\s]+)([A-Za-z0-9][A-Za-z0-9-]{3,23})/gi, (_m, pre: string, code: string) => `${pre}${keepLast3(code)}`)
    .replace(/\b[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}\b/g, (m) => keepLast3(m));
}

// ---------- форма акції ----------

/** `dd.MM.yyyy` (поле «Початок/Завершення» акції) -> `YYYY-MM-DD`; некоректне -> `""`. */
export function parseDmy(s: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  if (!m) return "";
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return d.getUTCFullYear() === +m[3] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1] ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** Помилки полів загального коду акції «Лише за кодом»; порожній об'єкт - можна зберігати. */
export function couponFormErrors(v: { code: string; maxUses: string; from: string; to: string }, t: Translator<"promos"> = ukT("promos")): { code?: string; maxUses?: string; period?: string } {
  const out: { code?: string; maxUses?: string; period?: string } = {};
  const code = sharedCodeError(v.code, t);
  if (code) out.code = code;
  const mu = maxUsesError(v.maxUses, t);
  if (mu) out.maxUses = mu;
  if (!v.from || !v.to) out.period = t("validation.codePeriodRequired");
  else if (v.to < v.from) out.period = t("validation.codePeriodOrder");
  return out;
}

// ---------- форма нової акції (TASK-792) ----------

/** `YYYY-MM-DD` -> `dd.MM.yyyy` для повідомлень і перегляду; некоректне -> `""`. */
export function ymdToDmy(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

/** Помилка періоду нової акції; `today` - `YYYY-MM-DD` у зоні браузера. */
export function promoPeriodError(from: string, to: string, today: string, t: Translator<"promos"> = ukT("promos")): string | null {
  if (!from || !to) return t("validation.periodRequired");
  if (to < from) return t("validation.periodOrder");
  if (from < today) return t("validation.periodPast", { date: ymdToDmy(today) });
  return null;
}

/** Тексти 422/409 створення акції за кодом; серверне `message` не показуємо. */
const PROMO_CODES = ["invalid_name", "invalid_discount", "invalid_access", "invalid_period", "unknown_reference", "promotion_in_campaign"] as const;

export function humanizePromoError(e: unknown, t: Translator<"promos"> = ukT("promos"), common?: CommonError): string {
  const own = e instanceof BeautyApiError ? PROMO_CODES.find((c) => c === e.code) : undefined;
  return own ? t(`promoError.${own}`) : humanizeMarketingError(e, t("errors.launch"), t, common);
}
