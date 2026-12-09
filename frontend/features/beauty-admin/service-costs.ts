import { exceedsPrice, payoutOf } from "./analytics/finance";
import type { Translator } from "@/lib/i18n";
import { createFormatter, type Formatter } from "@/lib/i18n/format";
import { ukT } from "@/lib/i18n/uk";
import type { ServiceCost, ServiceCostInput } from "./types";

/** Валідація полів редактора собівартості (§24.6.1, §24.8.2): ті самі межі, що й у backend (`invalid_cost`, `invalid_master_percent`). */

export const MAX_COST = 1_000_000;

export interface CostFormValues {
  cost: string;
  percent: string;
}
export interface CostFormErrors {
  cost?: string;
  percent?: string;
}

type T = Translator<"services">;
/** Форматер активної локалі (`useFormat()`); за замовчуванням uk/UAH. */
type Money = Pick<Formatter, "money" | "moneyExact" | "percent">;
const UK_FORMAT: Money = createFormatter({ locale: "uk" });
export const currencySymbol = (f: Pick<Formatter, "money">) => f.money(0).replace(/[\d\s,.]/g, "");

const NUMBER = /^-?\d+(?:[.,]\d+)?$/;

/** Рядок із крапкою чи комою -> число; порожній -> `null`; сміття -> `"invalid"`. */
export function parseDecimal(raw: string): number | null | "invalid" {
  const t = raw.trim().replace(/\s/g, "");
  if (t === "") return null;
  if (!NUMBER.test(t)) return "invalid";
  return Number(t.replace(",", "."));
}

/** Не більше 2 знаків після коми, без похибки плаваючої коми. */
const decimals = (raw: string) => (raw.trim().replace(",", ".").split(".")[1] ?? "").length;

export function validateCostForm(v: CostFormValues, t: T = ukT("services"), f: Money = UK_FORMAT): { errors: CostFormErrors; value?: Pick<ServiceCostInput, "costAmount" | "masterPercent"> } {
  const errors: CostFormErrors = {};
  const cost = parseDecimal(v.cost);
  if (cost === null) errors.cost = t("cost.required");
  else if (cost === "invalid") errors.cost = t("cost.notNumber");
  else if (cost < 0) errors.cost = t("cost.negative");
  else if (cost > MAX_COST) errors.cost = t("cost.tooBig", { currency: currencySymbol(f) });
  else if (decimals(v.cost) > 2) errors.cost = t("cost.decimals");

  const percent = parseDecimal(v.percent);
  if (percent === "invalid") errors.percent = t("cost.percentNotNumber");
  else if (percent !== null && percent < 0) errors.percent = t("cost.percentNegative");
  else if (percent !== null && percent > 100) errors.percent = t("cost.percentTooBig");
  else if (percent !== null && decimals(v.percent) > 2) errors.percent = t("cost.decimals");

  if (errors.cost || errors.percent || cost === null || cost === "invalid") return { errors };
  return { errors, value: { costAmount: cost, masterPercent: percent === null || percent === "invalid" ? null : percent } };
}

export const toFormValues = (c?: Pick<ServiceCost, "costAmount" | "masterPercent">): CostFormValues => ({
  cost: c ? String(c.costAmount).replace(".", ",") : "",
  percent: c && c.masterPercent !== null ? String(c.masterPercent).replace(".", ",") : "",
});

/** Попередження, якщо собівартість + виплата (від ціни) більші за ціну; `null` - усе гаразд або значення ще некоректні. */
export function lossWarning(price: number | undefined, v: CostFormValues, t: T = ukT("services"), f: Money = UK_FORMAT): string | null {
  const { value } = validateCostForm(v);
  if (price === undefined || !value || !exceedsPrice(price, value.costAmount, value.masterPercent)) return null;
  const total = value.costAmount + payoutOf(price, value.masterPercent);
  return t("cost.loss", { total: f.moneyExact(total), price: f.moneyExact(price) });
}

/** Підпис для колонки списку: сума й відсоток майстру або «не задано». */
export function costSummary(c: Pick<ServiceCost, "costAmount" | "masterPercent"> | undefined, t: T = ukT("services"), f: Money = UK_FORMAT): string {
  if (!c) return t("cost.notSet");
  return c.masterPercent !== null ? t("cost.summary", { amount: f.moneyExact(c.costAmount), percent: f.percent(c.masterPercent) }) : f.moneyExact(c.costAmount);
}
