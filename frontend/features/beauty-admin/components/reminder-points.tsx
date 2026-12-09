import { useFormat, useT } from "@/lib/i18n";
import { offsetLabel, reminderLine } from "../reminders";
import type { AppointmentReminders } from "../types";

/** Точки нагадувань запису (лише читання, §22.11): спосіб, коли надсилається й статус; пропуск пояснено причиною. */
export function ReminderPoints({ reminders, timezone }: { reminders: AppointmentReminders; timezone?: string }) {
  const t = useT("calendar");
  const fmt = useFormat();
  const points = reminders.points ?? [];
  // Невідомий статус показуємо кодом, невідому причину пропуску - загальним текстом.
  const statusText = (s: string) => (t.has(`reminders.status.${s}`) ? t(`reminders.status.${s}` as "reminders.status.sent") : s);
  const skipText = (s: string) => (t.has(`reminders.skip.${s}`) ? t(`reminders.skip.${s}` as "reminders.skip.merged") : t("reminders.unknownReason"));
  return (
    <section aria-label={t("reminders.title")} data-testid="reminder-points" className="flex flex-col gap-1.5 rounded-xl bg-(--page) p-3 text-sm">
      <h3 className="text-sm font-semibold">{t("reminders.title")}</h3>
      <p>{reminderLine(reminders.method, reminders.offsetsMinutes, t)}</p>
      {points.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
          {points.map((p) => (
            <li key={`${p.kind}-${p.offsetMinutes}`}>
              <span className="font-semibold">
                {t(p.kind === "call" ? "reminders.call" : "reminders.message", { offset: offsetLabel(p.offsetMinutes, t) })}
              </span>
              {`: ${fmt.dateTime(p.dueAt, timezone)}`}
              <span className="text-(--muted)">
                {` · ${statusText(p.status)}`}
                {p.skipReason ? ` (${skipText(p.skipReason)})` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : reminders.method !== "none" ? (
        <p className="text-[13px] text-(--muted)">{t("reminders.noPoints")}</p>
      ) : null}
    </section>
  );
}
