/** Фасад i18n: компоненти імпортують лише звідси (`use-intl` поза `lib/i18n` заборонено ESLint). */
export { I18nProvider, useFormat, useLocale, useMoneyFormat, useT } from "./provider";
export { LanguageSwitcher } from "./language-switcher";
export { LOCALES, LOCALE_COOKIE, DEFAULT_LOCALE, FALLBACK_TIME_ZONE, resolveLocale } from "./config";
export type { Currency, Locale, Namespace } from "./config";
export type { MessageKey, Translator } from "./types";
