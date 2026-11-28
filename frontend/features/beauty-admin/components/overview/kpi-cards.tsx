import type { OverviewKpi } from "../../types";
import { Icon, type IconName } from "../icons";
import { SHADOW_SM } from "./card";

const ACCENTS: { icon: IconName; box: string }[] = [
  { icon: "calendar", box: "bg-(--surface-container) text-(--accent)" },
  { icon: "card", box: "bg-(--secondary-fixed)/50 text-(--secondary)" },
  { icon: "clients", box: "bg-(--surface-container) text-(--tertiary)" },
  { icon: "team", box: "bg-(--primary-fixed)/60 text-(--on-primary-fixed-variant)" },
];

/** KPI «Огляду»: тренд-бейджа й спарклайна немає - в OverviewKpi лише label/value/note (note стоїть біля числа, як одиниця в макеті). */
export function OverviewKpis({ items }: { items: OverviewKpi[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
      {items.map((k, i) => {
        const a = ACCENTS[i % ACCENTS.length];
        return (
          <li key={k.label} className={`relative flex flex-col justify-between overflow-hidden rounded-xl bg-white p-4 transition sm:p-6-shadow hover:shadow-md ${SHADOW_SM}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="t-label-sm mb-1 block tracking-wider text-(--outline) uppercase">{k.label}</span>
                <div className="flex flex-wrap items-baseline gap-x-1">
                  <span className="t-hl-lg whitespace-nowrap text-(--ink)">{k.value}</span>
                  {k.note ? <span className="t-body-sm text-(--outline)">{k.note}</span> : null}
                </div>
              </div>
              <div className={`flex size-10 flex-none items-center justify-center rounded-lg ${a.box}`}>
                <Icon name={a.icon} size={22} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
