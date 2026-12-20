import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./en";
import { uk } from "./uk";

/**
 * Мови застосунку. Англійська - за замовчуванням для нового користувача (мову пристрою не підхоплюємо:
 * вибір робиться явно перемикачем і зберігається, див. `locale.ts`). Рядки поза React - `tr`/`list`.
 */
export type Locale = "en" | "uk";
export const LOCALES: readonly Locale[] = ["en", "uk"];
export const DEFAULT_LOCALE: Locale = "en";

export const isLocale = (v: unknown): v is Locale => v === "en" || v === "uk";

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, uk: { translation: uk } },
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

/** Поточна мова (завжди одна з `LOCALES`). */
export const currentLocale = (): Locale => (isLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE);

/** Переклад поза React-компонентами (хелпери форматування); читає поточну мову в момент виклику. */
export const tr = (key: string, opts?: Record<string, unknown>): string => (opts ? i18n.t(key, opts) : i18n.t(key)) as string;

/** Масив рядків словника (місяці, дні тижня, форми множини). */
export const list = (key: string): string[] => i18n.t(key, { returnObjects: true }) as unknown as string[];

export default i18n;
