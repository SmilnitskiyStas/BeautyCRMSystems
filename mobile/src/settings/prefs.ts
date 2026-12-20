import { create } from "zustand";

/** Налаштування акаунта на пристрої (без сервера): формат часу, нагадування про оновлення стилю. */
export type TimeFormat = "24" | "12";

export interface Prefs {
  timeFormat: TimeFormat;
  /** Показувати на головній підказку «час оновити стиль» після довгої перерви. */
  styleNudge: boolean;
  /** localId запису, для якого підказку вже закрито. */
  nudgeDismissed: string | null;
}

export const DEFAULT_PREFS: Prefs = { timeFormat: "24", styleNudge: true, nudgeDismissed: null };
export const PREFS_KEY = "beauty.prefs.v1";

export interface PrefsKV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Толерантний розбір: невідомі/пошкоджені поля -> дефолт. */
export function parsePrefs(raw: string | null): Prefs {
  try {
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return {
      timeFormat: o.timeFormat === "12" || o.timeFormat === "24" ? o.timeFormat : DEFAULT_PREFS.timeFormat,
      styleNudge: typeof o.styleNudge === "boolean" ? o.styleNudge : DEFAULT_PREFS.styleNudge,
      nudgeDismissed: typeof o.nudgeDismissed === "string" ? o.nudgeDismissed : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const usePrefs = create<Prefs>(() => DEFAULT_PREFS);

export const setPrefs = (patch: Partial<Prefs>) => usePrefs.setState(patch);

/** Читає збережені налаштування в стор; збій сховища -> дефолти. */
export async function restorePrefs(kv: PrefsKV): Promise<Prefs> {
  let prefs = DEFAULT_PREFS;
  try {
    prefs = parsePrefs(await kv.getItem(PREFS_KEY));
  } catch {
    /* сховище недоступне */
  }
  usePrefs.setState(prefs);
  return prefs;
}

/** Зберігає кожну зміну стора; повертає відписку. */
export function startPrefsPersistence(kv: PrefsKV): () => void {
  return usePrefs.subscribe((s) => {
    const { timeFormat, styleNudge, nudgeDismissed } = s;
    void kv.setItem(PREFS_KEY, JSON.stringify({ timeFormat, styleNudge, nudgeDismissed })).catch(() => undefined);
  });
}
