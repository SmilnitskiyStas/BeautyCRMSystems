import type { BeautyDeps } from "../ports";
import { formatVisitLong, tr } from "../i18n";
import { enqueueMessage } from "./beauty-common";

export interface ConfirmationJobData { appointmentId: string }

/** Дата й час візиту у зоні закладу: «12 січня 2026 р. о 14:30» (uk) / «January 12, 2026 at 2:30 PM» (en). */
export function formatVisitTime(startsAt: Date, timezone: string, lang?: unknown): string {
  return formatVisitLong(startsAt, timezone, lang);
}

/**
 * beauty.confirmation: транзакційний лист-підтвердження запису (marketingConsent не потрібен).
 * Ключ ідемпотентності `confirmation:{appointmentId}` — повторний запуск не створює дубль.
 */
export async function processConfirmation(deps: BeautyDeps, data: ConfirmationJobData): Promise<"queued" | "skipped"> {
  const appt = await deps.data.getAppointment(data.appointmentId);
  if (!appt || !["pending", "confirmed"].includes(appt.status)) return "skipped";
  if (appt.startsAt.getTime() <= deps.now().getTime()) return "skipped"; // візит уже минув
  const client = await deps.data.getClient(appt.clientId);
  if (!client || !client.address) return "skipped";
  const d = await deps.data.getAppointmentDetails(appt.id);
  if (!d) return "skipped";
  const lang = client.language;
  const lines = [
    `${client.name && !/^(клієнт telegram|telegram client)$/i.test(client.name.trim()) ? tr(lang, "confirm.hello_name", client.name) : tr(lang, "confirm.hello")} ${tr(lang, "confirm.booked")}`,
    "",
    tr(lang, "confirm.location", d.locationName),
    ...(d.locationAddress ? [tr(lang, "confirm.address", d.locationAddress)] : []),
    tr(lang, "confirm.service", d.serviceName),
    tr(lang, "confirm.specialist", d.specialistName),
    tr(lang, "confirm.datetime", formatVisitTime(appt.startsAt, d.timezone, lang)),
    "",
    tr(lang, "confirm.bye"),
  ];
  const created = await enqueueMessage(deps, {
    tenantId: appt.tenantId, clientId: client.id, channel: client.channel, address: client.address,
    text: lines.join("\n"), idempotencyKey: `confirmation:${appt.id}`, kind: "confirmation",
  });
  return created ? "queued" : "skipped";
}
