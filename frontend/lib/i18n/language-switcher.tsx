"use client";

import { useRouter } from "next/navigation";
import { startTransition, useId } from "react";
import { LOCALES, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, isLocale } from "./config";
import { useLocale, useT } from "./provider";

/** Нативний select: доступний з клавіатури. Пише cookie й оновлює сторінку без зміни URL. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useT("common");
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  return (
    <select
      id={id}
      aria-label={t("language.label")}
      value={locale}
      onChange={(e) => {
        if (!isLocale(e.target.value)) return;
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `${LOCALE_COOKIE}=${e.target.value}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
        startTransition(() => router.refresh());
      }}
      className={
        className ??
        "t-label-md min-h-10 cursor-pointer rounded-lg border border-(--outline-variant) bg-transparent px-3 py-2 text-(--on-surface-variant) hover:text-(--ink)"
      }
    >
      {LOCALES.map((l) => (
        <option key={l} value={l} lang={l}>
          {t(`language.${l}`)}
        </option>
      ))}
    </select>
  );
}
