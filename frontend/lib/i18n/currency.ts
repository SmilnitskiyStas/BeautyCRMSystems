/** Валюта мережі (§37.4, §37.6): спільна валюта закладів tenant. */
import { FALLBACK_CURRENCY, type Currency } from "./config";

export type MoneyDisplay = { currency: Currency; currencyDisplay?: "code" };

/** Без закладів - UAH. Різні валюти (порушення інваріанта V1) - суми з ISO-кодом і warn у dev. */
export function networkMoney(locations: readonly { currency: Currency }[] | undefined): MoneyDisplay {
  const currency = locations?.[0]?.currency ?? FALLBACK_CURRENCY;
  if (!locations?.some((l) => l.currency !== currency)) return { currency };
  if (process.env.NODE_ENV !== "production") console.warn("[beauty] заклади мають різні валюти (контракт §37.4)");
  return { currency, currencyDisplay: "code" };
}

// shortcut: модульний стан лишився тільки для не-React форматерів шару `api/` (рядки з сумами у відповідях
// http-client/mock-*); прибрати, коли api віддаватиме числа, а форматуватимуть компоненти через useFormat.
let active: MoneyDisplay = { currency: FALLBACK_CURRENCY };
export const activeMoney = (): MoneyDisplay => active;
export function setActiveMoney(next: MoneyDisplay): void {
  active = next;
}
