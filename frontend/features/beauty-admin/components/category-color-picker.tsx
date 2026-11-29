"use client";

import { useRef, type KeyboardEvent } from "react";
import type { ServiceCategoryColor } from "../types";
import { CATEGORY_PALETTE, colorClass, type CategoryKey } from "./overview/category-color";

const OPTIONS: (ServiceCategoryColor | null)[] = [null, ...CATEGORY_PALETTE.map((c) => c.key)];
const FB_ALIAS: Partial<Record<CategoryKey, ServiceCategoryColor>> = { fb0: "blue", fb1: "rose", fb2: "olive", fb3: "slate" };
const FOCUS = "outline-offset-2 focus-visible:outline-2 focus-visible:outline-(--ink)";

/**
 * Вибір кольору категорії: радіогрупа з «Авто» (скидання) і swatch-ами палітри.
 * Roving tabindex: у групу один Tab-stop, стрілки переміщують і вибирають.
 * `autoKey` - колір, який буде застосовано автоматично (показується біля «Авто»).
 */
export function CategoryColorPicker({
  value,
  onChange,
  autoKey,
  disabled,
}: {
  value: ServiceCategoryColor | null;
  onChange: (v: ServiceCategoryColor | null) => void;
  autoKey: CategoryKey;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = OPTIONS.indexOf(value);

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (current + step + OPTIONS.length) % OPTIONS.length;
    onChange(OPTIONS[next]);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Колір категорії" onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        aria-label={`Авто (${CATEGORY_PALETTE.find((c) => c.key === (FB_ALIAS[autoKey] ?? autoKey))?.label ?? "без кольору"})`}
        ref={(el) => {
          refs.current[0] = el;
        }}
        tabIndex={current === 0 ? 0 : -1}
        disabled={disabled}
        onClick={() => onChange(null)}
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm disabled:opacity-60 ${FOCUS} ${value === null ? "border-(--ink) font-semibold" : "border-(--outline-variant)"}`}
      >
        <span aria-hidden="true" className={`size-3 rounded-full ${colorClass(autoKey)}`} />
        Авто
      </button>
      {CATEGORY_PALETTE.map((c, i) => {
        const checked = value === c.key;
        return (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={c.label}
            title={c.label}
            ref={(el) => {
              refs.current[i + 1] = el;
            }}
            tabIndex={current === i + 1 ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(c.key)}
            className={`flex size-9 items-center justify-center rounded-full text-white disabled:opacity-60 ${colorClass(c.key)} ${FOCUS} ${checked ? "ring-2 ring-(--ink) ring-offset-2" : ""}`}
          >
            {checked ? (
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 8.5l3.2 3.2L13 4.8" />
              </svg>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
