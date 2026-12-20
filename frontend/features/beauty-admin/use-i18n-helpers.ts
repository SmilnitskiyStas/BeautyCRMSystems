"use client";

import { useCallback, useMemo } from "react";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useLocale, useT, type Currency } from "@/lib/i18n";
import { aiErrorText } from "./ai-settings/messages";
import type { AnalyticsText } from "./analytics/text";
import { balanceLabel, formatMoney, formatQuantity, formatSigned, humanizeInventoryError, unitShort } from "./inventory/logic";
import { orderMoney } from "./inventory/orders";
import type { StockUnit } from "./inventory/types";
import { humanizeMarketingError, humanizePromoError } from "./marketing/logic";

/** Тривалість «1 г 30 хв» мовою інтерфейсу. */
export function useDuration() {
  const t = useT("calendar");
  return useCallback(
    (minutes: number) => {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      return [h ? t("duration.h", { h }) : "", m ? t("duration.m", { m }) : ""].filter(Boolean).join(" ");
    },
    [t],
  );
}

/** Помилки маркетингу й акцій мовою інтерфейсу. */
export function useMarketingErrorText() {
  const t = useT("promos");
  const errors = useErrorText();
  return {
    marketing: (e: unknown, fallback?: string) => humanizeMarketingError(e, fallback, t, errors.error),
    promo: (e: unknown) => humanizePromoError(e, t, errors.error),
  };
}

/** Помилки налаштувань ШІ (з окремими текстами для 429). */
export function useAiErrorText() {
  const t = useT("aiSettings");
  const errors = useErrorText();
  return useCallback((e: unknown, fallback?: string) => aiErrorText(e, t, errors.error, fallback), [t, errors]);
}

/** Переклад і форматування складу під активну локаль; `money` без валюти - валюта мережі (§37.6). */
export function useInventoryText() {
  const t = useT("inventory");
  const fmt = useFormat();
  const locale = useLocale();
  const errors = useErrorText();
  return useMemo(
    () => ({
      t,
      fmt,
      locale,
      unit: (u: StockUnit) => unitShort(u, t),
      quantity: (n: number, u: StockUnit) => formatQuantity(n, u, t),
      signed: (n: number, u: StockUnit) => formatSigned(n, u, t),
      balance: (n: number, u: StockUnit) => balanceLabel(n, u, t),
      money: (n: number, currency?: Currency) => (currency ? orderMoney(n, currency, locale) : formatMoney(n, fmt)),
      error: (e: unknown, fallback?: string) => humanizeInventoryError(e, fallback, t, errors.error),
    }),
    [t, fmt, locale, errors],
  );
}

/** Мова, формати (з валютою мережі) й тривалість для аналітики. */
export function useAnalyticsText(): AnalyticsText {
  const t = useT("analytics");
  const fmt = useFormat();
  const duration = useDuration();
  return useMemo(() => ({ t, fmt, duration }), [t, fmt, duration]);
}
