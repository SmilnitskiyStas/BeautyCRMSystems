import i18n, { DEFAULT_LOCALE, isLocale, type Locale } from "./index";

/** Мінімальне key-value сховище (AsyncStorage сумісне); у тестах - in-memory. */
export interface LocaleKV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export const LOCALE_KEY = "beauty.locale.v1";

/** Читає збережену мову й застосовує її; немає/пошкоджено/збій сховища -> англійська за замовчуванням. */
export async function restoreLocale(kv: LocaleKV): Promise<Locale> {
  let locale: Locale = DEFAULT_LOCALE;
  try {
    const saved = await kv.getItem(LOCALE_KEY);
    if (isLocale(saved)) locale = saved;
  } catch {
    /* сховище недоступне -> дефолт */
  }
  await i18n.changeLanguage(locale);
  return locale;
}

/** Миттєво перемикає мову (екрани перемальовує react-i18next) і зберігає вибір; збій запису не скасовує перемикання. */
export async function chooseLocale(locale: Locale, kv: LocaleKV): Promise<void> {
  await i18n.changeLanguage(locale);
  try {
    await kv.setItem(LOCALE_KEY, locale);
  } catch {
    /* вибір діє до закриття застосунку */
  }
}
