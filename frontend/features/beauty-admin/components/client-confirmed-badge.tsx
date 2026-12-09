import { useFormat, useT } from "@/lib/i18n";
import { Badge } from "./ui";

/** «Клієнт підтвердив візит {час}» (§23.10): момент підтвердження кнопкою в чаті, у зоні закладу. */
export function ConfirmedBadge({ at, timezone }: { at: string; timezone?: string }) {
  const t = useT("calendar");
  const fmt = useFormat();
  return (
    <Badge tone="ok" className="self-start" >
      <span data-testid="client-confirmed">
        <span aria-hidden="true">✓ </span>
        {t("confirmedAt", { date: fmt.dateTime(at, timezone) })}
      </span>
    </Badge>
  );
}
