/* eslint-disable no-restricted-syntax -- тексти, які отримує КЛІЄНТ (дзеркало сервера §26.10): мовою адмінки не перекладаються. */
import type { CampaignType, CouponMode, DiscountType } from "./types";

export const PROMO_TEMPLATE = "{name}, для вас знижка {discount} на {service} до {valid_to}.";
export const CODE_TEMPLATE = "{name}, ваш код {code}: знижка {discount} на {service} до {valid_to}.";
export const NEWS_TEMPLATE = "{name}, у нас новини! Дивіться, що з'явилося в закладі.";

// ---------- приклад повідомлення (§26.10) ----------

export interface SampleContext {
  discount?: string;
  services?: string[];
  validFrom?: string;
  validTo?: string;
  /** Код для прикладу: `ABCDE-FGHJK` або загальний код. */
  code?: string;
  name?: string;
}

export const SAMPLE_PERSONAL_CODE = "ABCDE-FGHJK";
export const UNSUBSCRIBE_LINE = "Щоб не отримувати акції, напишіть «Стоп» або натисніть кнопку «Не надсилати акції».";

export function formatDiscount(type: DiscountType, value: number): string {
  return type === "percent" ? `${value}%` : `${value} грн`;
}

export function serviceList(names: string[]): string {
  if (names.length === 0) return "усі послуги";
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} та ще ${names.length - 3}`;
}

const sanitize = (v: string) => [...v.replace(/[\x00-\x1f\x7f]+/g, " ").trim()].slice(0, 80).join("");

/** Підставляє значення в шаблон; невідомі підстановки лишає як є (валідація їх відсікає окремо). */
export function renderTemplate(template: string, c: SampleContext): string {
  const map: Record<string, string> = {
    name: c.name ?? "Вітаємо",
    discount: c.discount ?? "",
    service: serviceList(c.services ?? []),
    valid_from: c.validFrom ?? "",
    valid_to: c.validTo ?? "без обмеження строку",
    code: c.code ?? "",
  };
  return template.replace(/\{([^{}]*)\}/g, (m, k: string) => (k in map ? sanitize(map[k]) : m));
}

/** Рядки, які додає код і які менеджер не може прибрати (показуються сірим у редакторі). */
export function fixedLines(o: { type: CampaignType; couponMode: CouponMode; template: string }, c: SampleContext): string[] {
  const lines: string[] = [];
  if (o.type === "promo") {
    lines.push(
      `Умови: знижка ${c.discount ?? "{discount}"} на ${serviceList(c.services ?? [])}, діє з ${c.validFrom ?? "{valid_from}"} по ${c.validTo ?? "без обмеження строку"}. Одна знижка на запис, не сумується з іншими акціями.`,
    );
  }
  if (o.couponMode !== "none" && !o.template.includes("{code}")) lines.push(`Ваш код: ${c.code ?? SAMPLE_PERSONAL_CODE}`);
  lines.push(UNSUBSCRIBE_LINE);
  return lines;
}

export function sampleMessage(o: { type: CampaignType; couponMode: CouponMode; template: string }, c: SampleContext): string {
  const defined = Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as SampleContext;
  const ctx = { name: "Олена", code: SAMPLE_PERSONAL_CODE, ...defined };
  return [renderTemplate(o.template, ctx), ...fixedLines(o, ctx)].join("\n\n");
}

export function sampleButtons(couponMode: CouponMode): string[] {
  return [couponMode === "none" ? "📅 Записатися" : "🎟 Записатися зі знижкою", "🔕 Не надсилати акції"];
}
