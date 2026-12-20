"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { useAnalyticsText } from "../use-i18n-helpers";
import { PRESETS, validateRange, type DateRange, type RangePreset, type RangeState } from "../analytics/ranges";
import { computeDelta, type DeltaView } from "../analytics/delta";
import type { AnalyticsKpi } from "../analytics/kpis";
import { FIELD_INPUT, FIELD_LABEL, PrimaryButton } from "./ui";
import { Icon } from "./icons";
import { SHADOW_SM } from "./overview/card";

/** Текст дельти: напрямок передає і стрілка, і знак числа, і текст для зчитувачів (не лише колір, §19.3). `badge` - пілюля з фоном (KPI-картки). */
export function DeltaText({ view, badge = false }: { view: DeltaView | null; badge?: boolean }) {
  if (!view) return null;
  const tone = view.tone === "good" ? "text-[#145A32]" : view.tone === "bad" ? "text-[#9B1C1C]" : "text-(--on-surface-variant)";
  const bg = badge ? (view.tone === "good" ? "rounded-full bg-[#E3F3E8] px-2 py-0.5" : view.tone === "bad" ? "rounded-full bg-[#FBE4E2] px-2 py-0.5" : "rounded-full bg-(--surface-container) px-2 py-0.5") : "";
  return (
    <span className={`t-label-md font-semibold ${tone} ${bg}`} data-tone={view.tone}>
      <span aria-hidden="true">{view.text}</span>
      <span className="sr-only">{view.sr}</span>
    </span>
  );
}

/** Пілюля «↗ +14,2% до попер. періоду»: зміна виручки відносно попереднього періоду (формула §19.3); поза текстом є sr-підпис. */
export function ComparePill({ cur, prev }: { cur: number; prev: number }) {
  const { t, fmt } = useAnalyticsText();
  const d = computeDelta(cur, prev);
  if (!d) return null;
  const dir = d.abs > 0 ? 1 : d.abs < 0 ? -1 : 0;
  const pct = d.pct === null ? "—" : `${d.pct > 0 ? "+" : d.pct < 0 ? "−" : ""}${fmt.number(Math.abs(d.pct), { maximumFractionDigits: 1 })}%`;
  const tone = dir > 0 ? "text-[#145A32]" : dir < 0 ? "text-[#9B1C1C]" : "text-(--on-surface-variant)";
  return (
    <span data-testid="compare-pill" data-tone={dir > 0 ? "good" : dir < 0 ? "bad" : "neutral"} className={`t-label-lg flex min-h-11 items-center gap-1.5 rounded-xl bg-(--surface-container) px-3 ${tone}`}>
      <span aria-hidden="true">{dir > 0 ? "↗" : dir < 0 ? "↘" : "→"}</span>
      <span>{t("compare.pill", { pct })}</span>
      <span className="sr-only">{t(dir > 0 ? "compare.up" : dir < 0 ? "compare.down" : "compare.same")}</span>
    </span>
  );
}

/** Таблиця в стилі Atelier (вкладки «Заклади» й «Акції»): світла шапка, ряди з роздільниками, прокрутка з клавіатури. */
export function AtelierTable({ headers, children, minWidth = 560, caption }: { headers: string[]; children: ReactNode; minWidth?: number; caption: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full border-collapse text-left text-sm" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="bg-(--surface-low)">
            {headers.map((h) => (
              <th key={h} scope="col" className="t-label-sm px-3 py-3 font-semibold tracking-wider text-(--outline) uppercase">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Прості KPI (вкладки «Заклади» й «Акції»): картки в стилі Atelier без графічних акцентів. */
export function AnalyticsKpiGrid({ items }: { items: AnalyticsKpi[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((k) => (
        <div key={k.label} className={`flex flex-col gap-1 rounded-xl bg-white p-6 ${SHADOW_SM}`}>
          <div className="t-label-sm tracking-wider text-(--outline) uppercase">{k.label}</div>
          <div className="t-hl-sm text-(--ink)">{k.value}</div>
          {k.delta ? (
            <div>
              <DeltaText view={k.delta} badge />
            </div>
          ) : null}
          {k.note ? <div className="t-body-sm text-(--outline)">{k.note}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function ExportButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useT("analytics");
  return (
    <PrimaryButton disabled={disabled} onClick={onClick}>
      <Icon name="download" size={18} />
      {t("exportCsv")}
    </PrimaryButton>
  );
}

// ---------- перемикач діапазону ----------

interface RangeSwitcherProps {
  state: RangeState;
  /** Фактичний діапазон (для підстановки у «Власний від–до»). */
  resolved: DateRange | null;
  onChange: (next: RangeState) => void;
}

/**
 * Перемикач діапазону: `radiogroup` (стрілки/Home/End переміщують вибір, Tab - у групу й з неї), працює на 320 px (перенос рядків).
 * «Власний від–до»: два поля дати з валідацією (`from <= to`, до 366 днів) і зрозумілою помилкою.
 */
export function RangeSwitcher({ state, resolved, onChange }: RangeSwitcherProps) {
  const t = useT("analytics");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (preset: RangePreset) => {
    if (preset === "custom") {
      const base = state.custom ?? resolved;
      onChange({ ...state, preset, custom: base ? { ...base } : null });
    } else onChange({ ...state, preset, custom: null });
  };

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = PRESETS.indexOf(state.preset);
    const last = PRESETS.length - 1;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % PRESETS.length : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i + last) % PRESETS.length : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    select(PRESETS[next]);
    refs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label={t("range.label")} onKeyDown={onKey} className={`flex flex-wrap gap-1 rounded-xl bg-white p-1 ${SHADOW_SM}`}>
        {PRESETS.map((p, i) => {
          const checked = state.preset === p;
          return (
            <button
              key={p}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => select(p)}
              className={`t-label-lg min-h-11 cursor-pointer rounded-lg border-0 px-3 transition-colors ${checked ? "bg-(--accent) text-white" : "bg-transparent text-(--on-surface-variant) hover:bg-(--surface-container)"}`}
            >
              {t(`preset.${p}`)}
            </button>
          );
        })}
      </div>
      {state.preset === "custom" ? <CustomRange key={`${state.custom?.from}|${state.custom?.to}`} initial={state.custom ?? resolved} onApply={(r) => onChange({ ...state, custom: r })} /> : null}
    </div>
  );
}

function CustomRange({ initial, onApply }: { initial: DateRange | null; onApply: (r: DateRange) => void }) {
  const tx = useAnalyticsText();
  const { t } = tx;
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const error = validateRange(from, to, tx);
  const same = initial?.from === from && initial?.to === to;
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!error) onApply({ from, to });
      }}
    >
      <label className="flex min-w-[140px] flex-1 flex-col gap-1 sm:flex-none">
        <span className={FIELD_LABEL}>{t("range.from")}</span>
        <input type="date" className={FIELD_INPUT} value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "range-error" : undefined} />
      </label>
      <label className="flex min-w-[140px] flex-1 flex-col gap-1 sm:flex-none">
        <span className={FIELD_LABEL}>{t("range.to")}</span>
        <input type="date" className={FIELD_INPUT} value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "range-error" : undefined} />
      </label>
      <PrimaryButton type="submit" disabled={!!error || same}>
        {t("range.apply")}
      </PrimaryButton>
      {error ? (
        <p id="range-error" role="alert" className="m-0 w-full text-sm font-semibold text-[#9B1C1C]">
          {error}
        </p>
      ) : null}
    </form>
  );
}
