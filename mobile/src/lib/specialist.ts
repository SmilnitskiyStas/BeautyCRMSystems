import { currentLocale, list, tr } from "@/i18n";

/** Хелпери картки майстра (без Intl; мова - поточна з `@/i18n`). */

/** Індекс форми [1 / 2–4 / 5+] у `plural.*`: uk за правилами слов'янської множини, en - one/other (власні правила, без Intl). */
function pluralIndex(n: number): 0 | 1 | 2 {
  if (currentLocale() !== "uk") return n === 1 ? 0 : 1;
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return 2;
  if (mod10 === 1) return 0;
  if (mod10 >= 2 && mod10 <= 4) return 1;
  return 2;
}

const pluralWord = (key: "years" | "reviews", n: number): string => list(`plural.${key}`)[pluralIndex(n)];

/** «1 рік / 2–4 роки / 5+ років досвіду» (uk) / «1 year of experience» (en); null/0/від'ємне -> null (приховати). */
export function experienceLabel(years: number | null | undefined): string | null {
  if (years == null || !Number.isFinite(years) || years <= 0) return null;
  const n = Math.floor(years);
  return tr("specialist.experience", { n, word: pluralWord("years", n) });
}

/** «відгук / відгуки / відгуків» / «review / reviews». */
export const reviewsWord = (n: number): string => pluralWord("reviews", n);

/** «★ 4.8 · 23 відгуки» або null, якщо рейтингу немає. */
export function ratingLabel(rating: number | null | undefined, count: number | undefined): string | null {
  if (rating == null || !count) return null;
  return `★ ${rating.toFixed(1)} · ${count} ${reviewsWord(count)}`;
}

/** Ініціали для аватара-фолбека: до двох перших літер слів («Анна Коваль» -> «АК»). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  const second = parts.length > 1 ? (Array.from(parts[1])[0] ?? "") : "";
  return (first + second).toUpperCase();
}

/** Зірки відгуку: «★★★★☆». */
export const stars = (rating: number): string => {
  const r = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(r) + "☆".repeat(5 - r);
};

/** ISO -> «12 жовтня 2026» / «October 12, 2026» без Intl. */
export function reviewDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return tr("dates.dayMonthYear", { day: Number(m[3]), month: list("months")[Number(m[2]) - 1] ?? "", year: m[1] });
}
