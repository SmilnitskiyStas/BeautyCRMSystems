/** Конфіг i18n адмінки (ADR-030). Єдине місце, де живуть коди локалей, cookie і Intl-локалі. */

export const LOCALES = ["uk", "pl"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "uk";

export const LOCALE_COOKIE = "beauty_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const INTL_LOCALE: Record<Locale, string> = { uk: "uk-UA", pl: "pl-PL" };

export const CURRENCIES = ["UAH", "PLN"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = "UAH";

export const FALLBACK_CURRENCY: Currency = DEFAULT_CURRENCY;

/** Відсутнє чи хибне поле - порушення контракту §37.6: fallback і warn у dev. */
function contractFallback<T extends string>(field: string, v: unknown, fallback: T): T {
  if (process.env.NODE_ENV !== "production") console.warn(`[beauty] контракт §37.6: ${field} = ${JSON.stringify(v)}, використано ${fallback}`);
  return fallback;
}

export function requireTimeZone(v: unknown): string {
  if (typeof v === "string" && v) {
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: v });
      return v;
    } catch {
      /* невідома зона */
    }
  }
  return contractFallback<string>("timezone", v, FALLBACK_TIME_ZONE);
}

export function requireCurrency(v: unknown): Currency {
  return (CURRENCIES as readonly unknown[]).includes(v) ? (v as Currency) : contractFallback("currency", v, FALLBACK_CURRENCY);
}

/** Зона, поки заклад її не віддав (дефолт продукту; не UTC, бо це зсув на 2-3 год без сигналу). */
export const FALLBACK_TIME_ZONE = "Europe/Kyiv";

export const NAMESPACES = ["common", "nav", "auth", "errors", "legal", "calendar", "clients", "services", "promos", "staff", "team", "locations", "settings", "onboarding", "shell", "inbox", "channels", "calls", "reminders", "aiSettings", "campaigns", "inventory", "productOrders", "analytics", "overview"] as const;
export type Namespace = (typeof NAMESPACES)[number];

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Значення cookie -> локаль; невідоме або порожнє -> uk. */
export function resolveLocale(raw: string | null | undefined): Locale {
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}

/** Перший збіг `pl*` / `uk*` в `Accept-Language`, інакше `undefined`. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | undefined {
  for (const part of (header ?? "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    if (/^pl(-|$)/.test(tag)) return "pl";
    if (/^uk(-|$)/.test(tag)) return "uk";
  }
  return undefined;
}

/** Порядок ADR-030 §2.2: валідна cookie -> Accept-Language -> uk. */
export function negotiateLocale(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  return isLocale(cookie) ? cookie : (localeFromAcceptLanguage(acceptLanguage) ?? DEFAULT_LOCALE);
}
