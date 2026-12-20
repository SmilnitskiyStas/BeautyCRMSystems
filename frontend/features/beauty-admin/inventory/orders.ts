import type { Currency, Locale, Translator } from "@/lib/i18n";
import { createFormatter } from "@/lib/i18n/format";
import { ukT } from "@/lib/i18n/uk";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { alertBadgeText, formatMoney, formatQuantity, humanizeInventoryError, type InventoryT } from "./logic";
import type { NamedRef, ProductRef, StockUnit } from "./types";

/**
 * Замовлення товарів клієнтами (ADR-026, контракт §33.13): типи адмін-API й чиста логіка екрана «Замовлення».
 * Цін закупівлі в DTO немає; суми - роздрібні, їх бачать усі з `inventory.view`.
 */

export type ProductOrderStatus = "pending_payment" | "paid" | "fulfilled" | "cancelled" | "expired" | "refunded";
/** `open` (за замовчуванням) = ефективні `pending_payment` + `paid`. */
export type ProductOrderStatusFilter = "open" | ProductOrderStatus | "all";
export type ProductOrderPaymentStatus = "pending" | "paid" | "failed" | "refunded";
export type ProductOrderSource = "web" | "ios" | "android";
export type ProductOrderCloseReason = "client" | "staff" | "stock_unavailable" | "expired" | "payment_failed";

export interface ProductOrderCustomer {
  name: string;
  /** Лише за `clients.contacts = full` (§30.5). */
  phone: string | null;
  phoneMasked: string | null;
}

export interface ProductOrderSummary {
  id: string;
  number: number;
  /** Ефективний статус. */
  status: ProductOrderStatus;
  location: NamedRef;
  customer: ProductOrderCustomer;
  lineCount: number;
  itemCount: number;
  total: number;
  currency: Currency;
  createdAt: string;
  reservationExpiresAt: string | null;
  paidAt: string | null;
  fulfilledAt: string | null;
  closedAt: string | null;
  /** Сервер може додати нові причини: невідомі показуємо нейтрально. */
  closeReason: string | null;
  paymentInProgress: boolean;
  refundInProgress: boolean;
}

export interface ProductOrderLine {
  product: ProductRef;
  /** Знімок назви й одиниці на момент замовлення. */
  name: string;
  unit: StockUnit;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ProductOrder extends ProductOrderSummary {
  lines: ProductOrderLine[];
  refundAmount: number | null;
  cancelNote: string | null;
  fulfilledBy: NamedRef | null;
  cancelledBy: NamedRef | null;
  /** Лише за `clients.view = all` і якщо замовлення прив'язане до клієнта. */
  clientId: string | null;
  payment: { status: ProductOrderPaymentStatus; attempts: number } | null;
  saleOperationId: string | null;
  returnOperationId: string | null;
  source: ProductOrderSource;
}

export interface ProductOrderQuery {
  status?: ProductOrderStatusFilter;
  locationId?: string;
  from?: string;
  to?: string;
  number?: number;
  cursor?: string;
  take?: number;
}

export interface ProductOrderCounts {
  /** Оплачені до видачі в закладах scope (сервер обмежує 1000). */
  paid: number;
}

export interface CancelProductOrderResult {
  order: ProductOrder;
  refundAmount: number;
}

export const CANCEL_REASON_MAX = 300;

// ---------- підписи ----------

type Tone = "ok" | "wait" | "now" | "neutral" | "promo";
export type OrdersT = Translator<"productOrders">;
const UK: OrdersT = ukT("productOrders");

/** Статус завжди словами; колір - додатковий сигнал. */
const view = (s: ProductOrderStatus, tone: Tone) => ({ label: UK(`status.${s}`), tone });
export const ORDER_STATUS_VIEW: Record<ProductOrderStatus, { label: string; tone: Tone }> = {
  pending_payment: view("pending_payment", "wait"),
  paid: view("paid", "now"),
  fulfilled: view("fulfilled", "ok"),
  cancelled: view("cancelled", "neutral"),
  expired: view("expired", "neutral"),
  refunded: view("refunded", "promo"),
};
export const orderStatusLabel = (s: ProductOrderStatus, t: OrdersT = UK) => t(`status.${s}`);

/** Чіпи статусу; API приймає один статус, тому «скасовані» й «прострочені» окремо. */
export const ORDER_STATUS_FILTERS = (["open", "all", "fulfilled", "cancelled", "refunded", "expired"] as const).map((id) => ({ id, label: UK(`filter.${id}`) }));

/** `null` для невідомих причин (не показуємо технічні коди). */
export const closeReasonLabel = (r: string | null, t: OrdersT = UK): string | null =>
  r && t.has(`closeReason.${r}`) ? t(`closeReason.${r}` as Parameters<OrdersT>[0]) : null;

export const orderNumberLabel = (n: number) => `№${n}`;

/** Телефон для відображення: повний (`clients.contacts = full`) або маска від сервера; без жодного - «—». */
export function customerPhone(c: Pick<ProductOrderCustomer, "phone" | "phoneMasked">): { text: string; masked: boolean } {
  if (c.phone) return { text: c.phone, masked: false };
  if (c.phoneMasked) return { text: c.phoneMasked, masked: true };
  return { text: "—", masked: true };
}

/** «Приховано» для скрінрідера: маска з крапок не озвучується осмислено. */
export const phoneAriaLabel = (c: Pick<ProductOrderCustomer, "phone" | "phoneMasked">, t: OrdersT = UK) => {
  const p = customerPhone(c);
  return p.masked && p.text !== "—" ? t("phoneHidden", { digits: p.text.replace(/\D/g, "").slice(-2) }) : undefined;
};

/** «2 позиції, 5 шт». */
export const orderSizeLabel = (o: Pick<ProductOrderSummary, "lineCount" | "itemCount">, t: OrdersT = UK) => t("size", { lines: o.lineCount, items: o.itemCount });

/** Сума у валюті замовлення (знімок §37), не мережі. */
export const orderMoney = (n: number, currency: Currency, locale: Locale = "uk") => formatMoney(n, createFormatter({ locale, currency }));
export const orderTotalLabel = (o: Pick<ProductOrderSummary, "total" | "currency">, locale: Locale = "uk") => orderMoney(o.total, o.currency, locale);
export const orderLineQuantity = (l: Pick<ProductOrderLine, "quantity" | "unit">, t?: InventoryT) => formatQuantity(l.quantity, l.unit, t);

/** Індикатори поряд зі статусом (словами). */
export function orderIndicators(o: Pick<ProductOrderSummary, "paymentInProgress" | "refundInProgress">, t: OrdersT = UK): string[] {
  return [...(o.paymentInProgress ? [t("paymentInProgress")] : []), ...(o.refundInProgress ? [t("refundInProgress")] : [])];
}

export const ordersBadgeText = alertBadgeText;

// ---------- пошук за номером ----------

/** «№1042», «#1042», «1042» -> 1042; порожньо -> `null` (без фільтра); некоректне -> `"invalid"`. */
export function parseOrderNumber(input: string): number | null | "invalid" {
  const t = input.trim().replace(/^[№#]\s*/, "");
  if (t === "") return null;
  if (!/^\d{1,9}$/.test(t)) return "invalid";
  const n = Number(t);
  return n > 0 ? n : "invalid";
}

// ---------- дії ----------

export interface OrderActions {
  fulfill: boolean;
  cancel: boolean;
  reconcile: boolean;
}

/**
 * Які дії доступні. `canManage` - право `inventory.manage` у закладі замовлення (`/scope`). Видача - лише з `paid`;
 * скасування - з `pending_payment|paid`, але не поки оплата чи повернення «в процесі» (там потрібна «Перевірити оплату»).
 */
export function orderActions(o: Pick<ProductOrderSummary, "status" | "paymentInProgress" | "refundInProgress">, canManage: boolean): OrderActions {
  if (!canManage) return { fulfill: false, cancel: false, reconcile: false };
  const busy = o.paymentInProgress || o.refundInProgress;
  return {
    fulfill: o.status === "paid" && !o.refundInProgress,
    cancel: (o.status === "paid" || o.status === "pending_payment") && !busy,
    reconcile: o.paymentInProgress,
  };
}

/** Пояснення в діалозі скасування. */
export function cancelExplanation(o: Pick<ProductOrderSummary, "status" | "total" | "currency">, t: OrdersT = UK, locale: Locale = "uk"): string {
  return o.status === "paid" ? t("cancelPaid", { total: orderTotalLabel(o, locale) }) : t("cancelUnpaid");
}
export const cancelButtonLabel = (o: Pick<ProductOrderSummary, "status" | "total" | "currency">, t: OrdersT = UK, locale: Locale = "uk") =>
  o.status === "paid" ? t("cancelRefundButton", { total: orderTotalLabel(o, locale) }) : t("cancelButton");

export function validateCancelReason(reason: string, t: OrdersT = UK): string | null {
  return reason.trim().length > CANCEL_REASON_MAX ? t("reasonTooLong", { max: CANCEL_REASON_MAX }) : null;
}

// ---------- помилки ----------

/** Тексти помилок замовлень: коди `product_order_not_found|order_*|payment_in_progress|...` - у `errors.ts`; тут - перекриття спільних кодів. */
export function humanizeOrderError(e: unknown, fallback?: string, t: OrdersT = UK, inventory: (e: unknown, fallback?: string) => string = humanizeInventoryError): string {
  if (e instanceof BeautyApiError) {
    if (e.code === "invalid_reason") return t("reasonTooLong", { max: CANCEL_REASON_MAX });
    if (t.has(`apiError.${e.code}`)) return t(`apiError.${e.code}` as Parameters<OrdersT>[0]);
  }
  return inventory(e, fallback);
}

// ---------- журнал руху (§33.14) ----------

/** «Продаж (замовлення №{n})» або «Продаж»; номера в журналі немає, тому з `productOrderId` - «за замовленням». */
export function saleMovementLabel(type: "sale" | "sale_return", productOrderId: string | null | undefined, t: InventoryT = ukT("inventory")): string {
  const label = t(`movement.${type}`);
  return productOrderId ? t("movement.byOrder", { label }) : label;
}
