import type { AppointmentRecord } from "@/storage/tokenStore";

/** Через скільки днів після візиту нагадуємо оновити стиль. */
export const STYLE_NUDGE_DAYS = 30;
const NOT_VISITED = new Set(["cancelled", "no_show"]);

/**
 * Останній відвіданий запис (минулий, не скасований і не «не з'явились»), якщо від нього минуло >= `STYLE_NUDGE_DAYS` і підказку для нього
 * ще не закрито; запис у майбутньому (будь-який активний) підказку гасить - клієнт уже записаний.
 */
export function styleNudgeCandidate(items: AppointmentRecord[], now: Date = new Date(), dismissed: string | null = null): AppointmentRecord | null {
  let last: AppointmentRecord | null = null;
  let lastTs = -Infinity;
  for (const r of items) {
    const ts = Date.parse(r.startsAt);
    if (Number.isNaN(ts)) continue;
    if (r.status && NOT_VISITED.has(r.status)) continue;
    if (ts >= now.getTime()) return null;
    if (ts > lastTs) {
      last = r;
      lastTs = ts;
    }
  }
  if (!last || last.localId === dismissed) return null;
  return now.getTime() - lastTs >= STYLE_NUDGE_DAYS * 86_400_000 ? last : null;
}

/** Цілих днів від візиту. */
export const daysSince = (iso: string, now: Date = new Date()): number => Math.floor((now.getTime() - Date.parse(iso)) / 86_400_000);

/** Минулі візити (без майбутніх), найновіші першими. */
export function visitHistory(items: AppointmentRecord[], now: Date = new Date()): AppointmentRecord[] {
  return items.filter((r) => Date.parse(r.startsAt) < now.getTime()).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
}
