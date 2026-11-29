import type { HeroKpi } from "../../analytics/kpis";
import { DeltaText } from "../analytics-parts";
import { Icon, type IconName } from "../icons";
import { SHADOW_SM } from "../overview/card";

const STYLE: Record<HeroKpi["id"], { icon: IconName; box: string; glow: string; bar: string }> = {
  revenue: { icon: "chart", box: "bg-(--primary-fixed)/60 text-(--on-primary-fixed-variant)", glow: "bg-(--primary-fixed)", bar: "bg-(--accent)" },
  check: { icon: "card", box: "bg-(--secondary-fixed)/50 text-(--secondary)", glow: "bg-(--secondary-fixed)", bar: "bg-(--secondary)" },
  completed: { icon: "calendar", box: "bg-(--surface-container) text-(--accent)", glow: "bg-(--surface-container-high)", bar: "bg-(--accent)" },
  clients: { icon: "clients", box: "bg-(--surface-container) text-(--tertiary)", glow: "bg-(--error-container)", bar: "bg-(--tertiary)" },
};

/** Чотири KPI макета «Аналітика»: розмите коло в куті, іконка 40px, число, бейдж-дельта, підпис і тонка смужка частки. */
export function HeroKpiCards({ items }: { items: HeroKpi[] }) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 xl:grid-cols-4" data-testid="hero-kpis">
      {items.map((k) => {
        const st = STYLE[k.id];
        return (
          <li key={k.id} className={`relative flex flex-col justify-between gap-4 overflow-hidden rounded-xl bg-white p-6 ${SHADOW_SM}`}>
            <span aria-hidden="true" className={`pointer-events-none absolute -top-8 -right-8 size-28 rounded-full opacity-40 blur-2xl ${st.glow}`} />
            <div className="relative flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="t-label-sm mb-1 block tracking-wider text-(--outline) uppercase">{k.label}</span>
                <span className="t-hl-lg block text-(--ink)">{k.value}</span>
              </div>
              <div className={`flex size-10 flex-none items-center justify-center rounded-lg ${st.box}`}>
                <Icon name={st.icon} size={22} />
              </div>
            </div>
            <div className="relative flex flex-col gap-2">
              {k.delta ? (
                <div>
                  <DeltaText view={k.delta} badge />
                </div>
              ) : null}
              <div className="t-body-sm text-(--on-surface-variant)">{k.note}</div>
              {k.bar ? (
                <div role="img" aria-label={`${k.bar.label}: ${k.bar.pct}%`} className="h-1.5 overflow-hidden rounded-full bg-(--surface-container-high)">
                  <div className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${st.bar}`} style={{ width: `${k.bar.pct}%` }} />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
