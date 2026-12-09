"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { accessOf } from "@/features/beauty-auth/access";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { networkMoney, setActiveMoney } from "@/lib/i18n/currency";
import { CurrencyProvider } from "@/lib/i18n/provider";
import { useLocations, useManagedLocations } from "../hooks/use-beauty-admin";

/** Задає валюту мережі для всього вмісту адмінки (§37.6). Поки заклади не завантажені - UAH. */
export function NetworkCurrency({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isManager = accessOf(user).can("locations.access", "all");
  const managed = useManagedLocations(isManager);
  const active = useLocations(!isManager);
  const value = networkMoney((isManager ? managed : active).data);
  setActiveMoney(value);

  const key = `${value.currency}${value.currencyDisplay ?? ""}`;
  const client = useQueryClient();
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current === key) return;
    previous.current = key;
    // Частина підписів із сумами формується під час запиту: перечитуємо їх у новій валюті.
    void client.invalidateQueries();
  }, [client, key]);

  return (
    <CurrencyProvider {...value}>
      <Fragment key={key}>{children}</Fragment>
    </CurrencyProvider>
  );
}
