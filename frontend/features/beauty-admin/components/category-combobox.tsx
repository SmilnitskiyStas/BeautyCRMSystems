"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useServiceCategories, useServices } from "../hooks/use-beauty-admin";
import { categoryColorWith, savedColorMap } from "./overview/category-color";
import { FIELD_INPUT, FIELD_LABEL } from "./ui";

const norm = (s: string) => s.trim().toLowerCase();
const LIST_MAX_PX = 256;

/**
 * Категорія послуги: combobox (WAI-ARIA, list autocomplete) зі списком уже наявних категорій
 * (з послуг + збережені кольори) і можливістю ввести нову. Значення - вільний рядок, як і раніше.
 */
export function CategoryCombobox({
  label,
  value,
  onChange,
  hint,
  maxLength,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  maxLength?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const t = useT("services");
  const fmt = useFormat();
  const listId = `${id}-list`;
  const services = useServices();
  const styles = useServiceCategories();
  const saved = savedColorMap(styles.data);
  const [open, setOpen] = useState(false);
  /** Фільтруємо лише після того, як користувач щось ввів (інакше відкриття показує всі категорії). */
  const [dirty, setDirty] = useState(false);
  const [active, setActive] = useState(-1);
  const [up, setUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const all = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of services.data ?? []) {
      const name = s.category?.trim();
      if (name && !seen.has(norm(name))) seen.set(norm(name), name);
    }
    for (const c of styles.data ?? []) if (c.name.trim() && !seen.has(norm(c.name))) seen.set(norm(c.name), c.name.trim());
    return [...seen.values()].sort(fmt.collator().compare);
  }, [services.data, styles.data, fmt]);

  const query = norm(value);
  const options = dirty && query ? all.filter((c) => norm(c).includes(query)) : all;
  const typed = value.trim();
  const canCreate = typed !== "" && !all.some((c) => norm(c) === query);
  const count = options.length + (canCreate ? 1 : 0);
  const optId = (i: number) => `${id}-o${i}`;

  function show() {
    if (disabled) return;
    const r = input.current?.getBoundingClientRect();
    if (r) {
      const below = window.innerHeight - r.bottom;
      setUp(below < LIST_MAX_PX && r.top > below);
    }
    setOpen(true);
  }
  function hide() {
    setOpen(false);
    setDirty(false);
    setActive(-1);
  }
  function pick(v: string) {
    onChange(v);
    hide();
    input.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (active >= 0) document.getElementById(optId(active))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        show();
        return;
      }
      if (count === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + count) % count);
    } else if (e.key === "Enter") {
      if (!open) return; // закритий список: Enter сабмітить форму як зазвичай
      e.preventDefault();
      if (active >= 0) pick(active < options.length ? options[active] : typed);
      else hide();
    } else if (e.key === "Escape") {
      if (!open) return; // закритий список: Esc обробляє батько (модалка/форма)
      e.stopPropagation();
      hide();
    } else if (e.key === "Tab") {
      hide();
    }
  }

  const describedBy = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div ref={root} className="relative">
        <input
          ref={input}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? optId(active) : undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          maxLength={maxLength}
          disabled={disabled}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setDirty(true);
            setActive(-1);
            if (!open) show();
          }}
          onFocus={show}
          onClick={show}
          onKeyDown={onKeyDown}
          className={`${FIELD_INPUT} pr-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) disabled:bg-(--page) disabled:text-(--muted)`}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={open ? t("combo.hide") : t("combo.show")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (open ? hide() : (input.current?.focus(), show()))}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-(--muted) disabled:opacity-60"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3.5 6l4.5 4.5L12.5 6" />
          </svg>
        </button>
        <ul
          id={listId}
          role="listbox"
          aria-label={t("combo.list")}
          hidden={!open}
          style={{ maxHeight: LIST_MAX_PX }}
          className={`absolute left-0 right-0 z-30 m-0 list-none overflow-y-auto rounded-xl border border-(--line) bg-white p-1 shadow-[0_8px_24px_rgba(30,27,46,0.18)] ${up ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          {options.map((c, i) => (
            <li
              key={norm(c)}
              id={optId(i)}
              role="option"
              aria-selected={norm(c) === query}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(c)}
              onMouseMove={() => setActive(i)}
              className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[15px] text-(--ink) ${active === i ? "bg-(--surface-container-high)" : ""} ${norm(c) === query ? "font-semibold" : ""}`}
            >
              <span aria-hidden="true" className={`size-3 shrink-0 rounded-full ${categoryColorWith(c, saved)}`} />
              <span className="min-w-0 truncate">{c}</span>
            </li>
          ))}
          {canCreate ? (
            <li
              id={optId(options.length)}
              role="option"
              aria-selected={false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(typed)}
              onMouseMove={() => setActive(options.length)}
              className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[15px] font-semibold text-(--accent) ${options.length ? "mt-1 border-t border-(--line)" : ""} ${active === options.length ? "bg-(--surface-container-high)" : ""}`}
            >
              <span className="min-w-0 truncate">{t("combo.create", { name: typed })}</span>
            </li>
          ) : null}
          {count === 0 ? (
            <li role="presentation" className="px-3 py-3 text-[13px] text-(--muted)">
              {t("combo.empty")}
            </li>
          ) : null}
        </ul>
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-(--muted)">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
