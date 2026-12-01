import { tr } from "@/i18n";
import { usePrefs } from "@/settings/prefs";

/** Година:хвилина за обраним форматом: 24 год «14:05» або 12 год «2:05 PM» / «2:05 пп» (без Intl). */
export function clockLabel(h: number, m: number): string {
  const mm = String(m).padStart(2, "0");
  if (usePrefs.getState().timeFormat === "24") return `${String(h).padStart(2, "0")}:${mm}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${tr(h < 12 ? "time12.am" : "time12.pm")}`;
}
