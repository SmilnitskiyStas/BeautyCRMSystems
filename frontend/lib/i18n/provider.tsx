"use client";

import { createTranslator } from "use-intl";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { DEFAULT_CURRENCY, FALLBACK_TIME_ZONE, type Currency, type Locale, type Namespace } from "./config";
import { createFormatter } from "./format";
import type { Translator } from "./types";

type Value = { locale: Locale; messages: Record<string, unknown>; timeZone: string; currency: Currency; currencyDisplay?: "code" };

const Ctx = createContext<Value | null>(null);

/** Лише для тестів (vitest.setup): чинні екрани без провайдера отримують uk. У проді не викликається. */
let fallback: Value | null = null;
export function setI18nFallback(v: Value | null): void {
  fallback = v;
}

/** `messages` - лише активна локаль (не передавати словники обох мов у клієнт). */
export function I18nProvider({
  locale,
  messages,
  timeZone = FALLBACK_TIME_ZONE,
  currency = DEFAULT_CURRENCY,
  children,
}: {
  locale: Locale;
  messages: Record<string, unknown>;
  timeZone?: string;
  currency?: Currency;
  children: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const value = useMemo(() => ({ locale, messages, timeZone, currency }), [locale, messages, timeZone, currency]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useI18n(): Value {
  const v = useContext(Ctx) ?? fallback;
  if (!v) throw new Error("I18nProvider відсутній: використовуйте LocaleBoundary у layout.");
  return v;
}

export function useLocale(): Locale {
  return useI18n().locale;
}

export function useT<N extends Namespace>(namespace: N): Translator<N> {
  const { locale, messages, timeZone } = useI18n();
  return useMemo(
    () => createTranslator({ locale, messages, namespace, timeZone }) as unknown as Translator<N>,
    [locale, messages, namespace, timeZone],
  );
}

export function useFormat() {
  return useMoneyFormat();
}

/** Форматер із валютою закладу чи замовлення; без аргументу - валюта мережі (§37.6). */
export function useMoneyFormat(own?: Currency) {
  const { locale, timeZone, currency, currencyDisplay } = useI18n();
  return useMemo(
    () => createFormatter({ locale, timeZone, currency: own ?? currency, currencyDisplay }),
    [locale, timeZone, own, currency, currencyDisplay],
  );
}

/** Перекриває лише валюту (мережі), решта контексту - з `I18nProvider`. */
export function CurrencyProvider({ currency, currencyDisplay, children }: { currency: Currency; currencyDisplay?: "code"; children: ReactNode }) {
  const parent = useI18n();
  const value = useMemo(() => ({ ...parent, currency, currencyDisplay }), [parent, currency, currencyDisplay]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
