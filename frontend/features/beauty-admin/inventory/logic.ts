import type { Translator } from "@/lib/i18n";
import { createFormatter, type Formatter } from "@/lib/i18n/format";
import { ukT } from "@/lib/i18n/uk";
import { currencySymbol } from "../service-costs";
import { BeautyApiError, humanizeError } from "@/features/beauty-auth/errors";
import type {
  AlertKind,
  Batch,
  BatchStatus,
  MovementType,
  ProductRef,
  StaffAlert,
  ProductPurpose,
  ProductRequest,
  StockUnit,
  SupplierRequest,
  WriteOffReason,
} from "./types";

/**
 * Чиста логіка складу (§32.4, §32.7, §32.9): без React і без реального годинника - «сьогодні» завжди передається
 * (`yyyy-MM-dd` у зоні закладу), тож усе тестується з фіксованою датою.
 */

// ---------- підписи ----------

/** Перекладач складу; за замовчуванням uk (ADR-030 §2.6). Компоненти передають свій через `useInventoryText`. */
export type InventoryT = Translator<"inventory">;
const UK: InventoryT = ukT("inventory");
const UK_FORMAT: Pick<Formatter, "money"> = createFormatter({ locale: "uk" });

export const UNIT_IDS: readonly StockUnit[] = ["pcs", "pack", "ml", "l", "g", "kg"];
export const unitShort = (u: StockUnit, t: InventoryT = UK) => t(`unit.${u}.short`);

export const REASONS: readonly WriteOffReason[] = ["expired", "damaged", "lost", "internal_use", "correction", "other"];
export const REASONS_NEEDING_NOTE: readonly WriteOffReason[] = ["correction", "other"];

export const BATCH_TONE: Record<BatchStatus, "ok" | "wait" | "promo" | "neutral"> = { active: "ok", expiring: "wait", expired: "promo", empty: "neutral" };

// ---------- кількості й гроші ----------

export const isIntegerUnit = (u: StockUnit) => u === "pcs" || u === "pack";

/** Кількість у тисячних (без похибки плаваючої коми). */
export const toMilli = (n: number) => Math.round(n * 1000);
export const fromMilli = (m: number) => m / 1000;

/** Десяткова кома, до 3 знаків, без зайвих нулів; тисячі - вузьким пробілом. */
export function formatNumber(n: number, maxDecimals = 3): string {
  const rounded = Number(n.toFixed(maxDecimals));
  const [int, frac] = Math.abs(rounded).toString().split(".");
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${rounded < 0 ? "−" : ""}${grouped}${frac ? `,${frac}` : ""}`;
}
export const formatQuantity = (n: number, unit: StockUnit, t: InventoryT = UK) => `${formatNumber(n)} ${unitShort(unit, t)}`;
/** Рух зі знаком: «+5 шт» / «−2 шт». */
export const formatSigned = (n: number, unit: StockUnit, t: InventoryT = UK) => `${n > 0 ? "+" : ""}${formatQuantity(n, unit, t)}`;
/** `f` - форматер із валютою мережі чи замовлення (§37.6); за замовчуванням uk/UAH. */
export const formatMoney = (n: number, f: Pick<Formatter, "money"> = UK_FORMAT) => `${formatNumber(n, 2)} ${currencySymbol(f)}`;

const DECIMAL = /^\d+(?:[.,]\d*)?$|^[.,]\d+$/;
const decimalsOf = (text: string) => (text.split(/[.,]/)[1] ?? "").length;
const MAX_AMOUNT = 1_000_000;

export type ParseResult = { value: number; error?: undefined } | { value?: undefined; error: string };

/** Кількість: > 0 (або ≥ 0 для підрахунку), ≤ 1 000 000, ≤ 3 знаків, ціле для шт/уп (§32.7 `invalid_quantity`). */
export function parseQuantity(raw: string, unit: StockUnit, opts: { allowZero?: boolean } = {}, t: InventoryT = UK): ParseResult {
  const text = raw.trim();
  if (text === "") return { error: t("parse.quantityRequired") };
  if (!DECIMAL.test(text)) return { error: t("parse.quantityNotNumber") };
  const value = Number(text.replace(",", "."));
  if (isIntegerUnit(unit) && (!Number.isInteger(value) || /[.,]/.test(text))) return { error: t("parse.integer", { unit: unitShort(unit, t) }) };
  if (decimalsOf(text) > 3) return { error: t("parse.decimals3") };
  if (value > MAX_AMOUNT) return { error: t("parse.maxMillion") };
  if (value < 0 || (!opts.allowZero && value === 0)) return { error: t("parse.positive") };
  return { value };
}

/** Необов'язкова кількість (мін. залишок): порожнє = `null`. */
export function parseOptionalMinStock(raw: string, unit: StockUnit, t: InventoryT = UK): { value: number | null; error?: string } {
  if (raw.trim() === "") return { value: null };
  const r = parseQuantity(raw, unit, { allowZero: true }, t);
  return r.error === undefined ? { value: r.value } : { value: null, error: r.error.replace(t("parse.quantityRequired"), t("parse.numberRequired")) };
}

/** Ціна: 0..1 000 000, ≤ 2 знаків (§32.7 `invalid_price`). Порожнє = `null`. */
export function parsePrice(raw: string, t: InventoryT = UK): { value: number | null; error?: string } {
  const text = raw.trim();
  if (text === "") return { value: null };
  if (!DECIMAL.test(text)) return { value: null, error: t("parse.priceNotNumber") };
  if (decimalsOf(text) > 2) return { value: null, error: t("parse.decimals2") };
  const value = Number(text.replace(",", "."));
  if (value > MAX_AMOUNT) return { value: null, error: t("parse.priceRange") };
  return { value };
}

/** Роздрібна ціна: обов'язкова (для `sale`/`both`), 0..1 000 000, ≤ 2 знаків. */
export function parseSalePrice(raw: string, t: InventoryT = UK): { value: number | null; error?: string } {
  if (raw.trim() === "") return { value: null, error: t("parse.salePriceRequired") };
  return parsePrice(raw, t);
}

/** Число в текст поля (десяткова кома). */
export const numberToField = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

// ---------- дати й терміни ----------

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isYmd(v: string): boolean {
  const m = YMD.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
const dayNumber = (ymd: string) => {
  const m = YMD.exec(ymd)!;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
};
/** Різниця діб `to - from` (від'ємна, якщо `to` раніше). */
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** Діб до закінчення від `today` (від'ємне для простроченої); `null` без терміну. */
export const daysToExpiry = (expiresOn: string | null, today: string): number | null =>
  expiresOn && isYmd(expiresOn) ? daysBetween(today, expiresOn) : null;

/** Статус партії (§32.4): прострочена `expires_on < today`; закінчується `<= today + soonDays`; порожня має пріоритет. */
export function batchStatus(b: { quantity: number; expiresOn: string | null }, today: string, soonDays: number): BatchStatus {
  if (b.quantity <= 0) return "empty";
  const d = daysToExpiry(b.expiresOn, today);
  if (d === null) return "active";
  if (d < 0) return "expired";
  return d <= soonDays ? "expiring" : "active";
}

/** Підпис терміну для таблиць: не лише колір (a11y). */
export function expiryLabel(expiresOn: string | null, today: string, t: InventoryT = UK): string {
  const d = daysToExpiry(expiresOn, today);
  if (d === null) return t("expiry.none");
  if (d < 0) return t("expiry.overdue", { d: -d });
  if (d === 0) return t("expiry.today");
  return t("expiry.left", { d });
}
export const dayWord = (n: number, t: InventoryT = UK): string => t("expiry.day", { d: n });

/** `2026-10-14` -> `14.10.2026`. */
export const formatYmd = (ymd: string | null | undefined) => {
  const m = ymd ? YMD.exec(ymd) : null;
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "—";
};

export const isLow = (quantity: number, effectiveMin: number | null) => effectiveMin !== null && effectiveMin > 0 && quantity < effectiveMin;

// ---------- FEFO (§32.4) ----------

/** FEFO: `expires_on ASC NULLS LAST, received_at ASC, id ASC`; партії з `quantity > 0`. */
export function fefoOrder<T extends Pick<Batch, "id" | "expiresOn" | "receivedAt" | "quantity">>(batches: readonly T[]): T[] {
  return batches
    .filter((b) => b.quantity > 0)
    .sort((a, b) => {
      if (a.expiresOn !== b.expiresOn) {
        if (a.expiresOn === null) return 1;
        if (b.expiresOn === null) return -1;
        return a.expiresOn < b.expiresOn ? -1 : 1;
      }
      if (a.receivedAt !== b.receivedAt) return a.receivedAt < b.receivedAt ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

export interface FefoTake {
  batchId: string;
  quantity: number;
}
export interface FefoPlan {
  takes: FefoTake[];
  /** Скільки не вдалося покрити (у тих самих одиницях); 0 = достатньо. */
  shortage: number;
  /** Скільки було доступно за правилом (без прострочених, якщо `skipExpired`). */
  available: number;
}

/** План списання `quantity` за FEFO; `skipExpired` - для переміщення (§32.4: прострочені не беруться). Рахує в тисячних. */
export function planFefo(
  batches: readonly Pick<Batch, "id" | "expiresOn" | "receivedAt" | "quantity">[],
  quantity: number,
  today: string,
  opts: { skipExpired?: boolean } = {},
): FefoPlan {
  const pool = fefoOrder(batches).filter((b) => !(opts.skipExpired && b.expiresOn !== null && b.expiresOn < today));
  const available = pool.reduce((s, b) => s + toMilli(b.quantity), 0);
  let left = toMilli(quantity);
  const takes: FefoTake[] = [];
  for (const b of pool) {
    if (left <= 0) break;
    const take = Math.min(left, toMilli(b.quantity));
    takes.push({ batchId: b.id, quantity: fromMilli(take) });
    left -= take;
  }
  return { takes, shortage: fromMilli(Math.max(0, left)), available: fromMilli(available) };
}

// ---------- валідація форм ----------

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;

const BARCODE = /^[0-9A-Za-z._-]{1,64}$/;
const PHONE = /^[0-9+()\-. ]+$/;

export interface ProductFormValues {
  name: string;
  /** Вузол дерева категорій; `""` - без категорії. */
  categoryId: string;
  unit: StockUnit;
  barcode: string;
  purpose: ProductPurpose;
  supplierId: string;
  purchasePrice: string;
  salePrice: string;
  minStock: string;
  trackExpiry: boolean;
  isActive: boolean;
  note: string;
}
export type ProductErrors = FieldErrors<"name" | "barcode" | "purchasePrice" | "salePrice" | "minStock" | "note">;

export function validateProduct(v: ProductFormValues, opts: { canEditCosts: boolean }, t: InventoryT = UK): ProductErrors {
  const e: ProductErrors = {};
  const name = v.name.trim();
  if (name.length < 1 || name.length > 200) e.name = t("valid.name");
  const barcode = v.barcode.trim();
  if (barcode && !BARCODE.test(barcode)) e.barcode = t("valid.barcode");
  if (opts.canEditCosts) {
    const p = parsePrice(v.purchasePrice, t);
    if (p.error) e.purchasePrice = p.error;
  }
  if (v.purpose !== "salon_use") {
    const s = parseSalePrice(v.salePrice, t);
    if (s.error) e.salePrice = s.error;
  }
  const m = parseOptionalMinStock(v.minStock, v.unit, t);
  if (m.error) e.minStock = m.error;
  if (v.note.trim().length > 500) e.note = t("valid.note500");
  return e;
}

/** Тіло запиту: ціна передається лише якщо є право `edit` (інакше сервер відповість 403). */
export function toProductRequest(v: ProductFormValues, opts: { canEditCosts: boolean; isEdit: boolean }): ProductRequest {
  const price = opts.canEditCosts ? parsePrice(v.purchasePrice).value : null;
  return {
    name: v.name.trim(),
    // Старе текстове `category` з форми не надсилається - категорія обирається в дереві.
    categoryId: v.categoryId || null,
    unit: v.unit,
    barcode: v.barcode.trim() || null,
    purpose: v.purpose,
    supplierId: v.supplierId || null,
    // PUT: відсутнє або null = без змін (очищення ціни не підтримується).
    ...(opts.canEditCosts && price !== null ? { purchasePrice: price } : {}),
    // salon_use: роздрібної ціни немає - завжди null.
    salePrice: v.purpose === "salon_use" ? null : parsePrice(v.salePrice).value,
    minStock: parseOptionalMinStock(v.minStock, v.unit).value,
    trackExpiry: v.trackExpiry,
    ...(opts.isEdit ? { isActive: v.isActive } : {}),
    note: v.note.trim() || null,
  };
}

export type SupplierErrors = FieldErrors<"name" | "contactName" | "phone" | "email" | "note">;
export function validateSupplier(v: { name: string; contactName: string; phone: string; email: string; note: string }, t: InventoryT = UK): SupplierErrors {
  const e: SupplierErrors = {};
  if (v.name.trim().length < 1 || v.name.trim().length > 200) e.name = t("valid.name");
  if (v.contactName.trim().length > 200) e.contactName = t("valid.contactName");
  const phone = v.phone.trim();
  if (phone && (phone.length > 32 || !PHONE.test(phone))) e.phone = t("valid.phone");
  const email = v.email.trim();
  if (email && (email.length > 320 || !email.includes("@"))) e.email = t("valid.email");
  if (v.note.trim().length > 500) e.note = t("valid.note500");
  return e;
}
export function toSupplierRequest(v: { name: string; contactName: string; phone: string; email: string; note: string; isActive: boolean }, isEdit: boolean): SupplierRequest {
  return {
    name: v.name.trim(),
    contactName: v.contactName.trim() || null,
    phone: v.phone.trim() || null,
    email: v.email.trim() || null,
    note: v.note.trim() || null,
    ...(isEdit ? { isActive: v.isActive } : {}),
  };
}

// ---------- рядки операцій ----------

export interface LineDraft {
  /** Стабільний ключ рядка для React. */
  key: string;
  productId: string;
  quantity: string;
  batchId: string;
  unitCost: string;
  expiresOn: string;
  lotNumber: string;
}
export const emptyLine = (key: string): LineDraft => ({ key, productId: "", quantity: "", batchId: "", unitCost: "", expiresOn: "", lotNumber: "" });

export type LineErrors = FieldErrors<"productId" | "quantity" | "unitCost" | "expiresOn" | "lotNumber" | "batchId">;
export interface LineContext {
  unitOf: (productId: string) => StockUnit | undefined;
  trackExpiry: (productId: string) => boolean;
}

/** Помилки рядків (за індексом); пусто = усе гаразд. `today` - дата закладу надходження. */
export function validateLines(
  lines: readonly LineDraft[],
  ctx: LineContext,
  opts: { mode: "receipt" | "stock"; today: string; canEditCosts?: boolean },
  t: InventoryT = UK,
): Record<number, LineErrors> {
  const out: Record<number, LineErrors> = {};
  const seen = new Set<string>();
  lines.forEach((l, i) => {
    const e: LineErrors = {};
    const unit = ctx.unitOf(l.productId);
    if (!l.productId || !unit) e.productId = t("valid.pickProduct");
    else {
      const q = parseQuantity(l.quantity, unit, {}, t);
      if (q.error) e.quantity = q.error;
      if (opts.mode === "stock") {
        const key = `${l.productId}|${l.batchId}`;
        if (seen.has(key)) e.productId = t("valid.duplicateBatch");
        seen.add(key);
      } else {
        if (opts.canEditCosts) {
          const p = parsePrice(l.unitCost, t);
          if (p.error) e.unitCost = p.error;
        }
        const exp = l.expiresOn.trim();
        if (exp) {
          if (!isYmd(exp)) e.expiresOn = t("valid.date");
          else if (exp < opts.today) e.expiresOn = t("valid.expiryPassed");
        } else if (ctx.trackExpiry(l.productId)) e.expiresOn = t("valid.expiryRequired");
        if (l.lotNumber.trim().length > 64) e.lotNumber = t("valid.lot");
      }
    }
    if (Object.keys(e).length > 0) out[i] = e;
  });
  return out;
}

export function validateReceiptHeader(v: { receivedOn: string; documentNumber: string; note: string }, today: string, t: InventoryT = UK): FieldErrors<"receivedOn" | "documentNumber" | "note"> {
  const e: FieldErrors<"receivedOn" | "documentNumber" | "note"> = {};
  if (v.receivedOn) {
    if (!isYmd(v.receivedOn)) e.receivedOn = t("valid.date");
    else if (v.receivedOn > today || daysBetween(v.receivedOn, today) > 365) e.receivedOn = t("valid.receivedRange");
  }
  if (v.documentNumber.trim().length > 64) e.documentNumber = t("valid.document");
  if (v.note.trim().length > 500) e.note = t("valid.comment500");
  return e;
}

export function validateWriteOffHeader(v: { reason: string; note: string }, t: InventoryT = UK): FieldErrors<"reason" | "note"> {
  const e: FieldErrors<"reason" | "note"> = {};
  if (!v.reason) e.reason = t("valid.pickReason");
  else if ((REASONS_NEEDING_NOTE as readonly string[]).includes(v.reason) && !v.note.trim()) e.note = t("valid.commentRequired");
  if (v.note.trim().length > 500) e.note = t("valid.comment500");
  return e;
}

// ---------- інвентаризація ----------

/** Різниця «підраховано - очікувано» (у тисячних, без похибки); `null`, якщо не рахували. */
export function stocktakeDifference(expected: number | null, counted: number | null, expectedShortage: number | null = null): number | null {
  if (counted === null) return null;
  // §32.17: різниця - до сальдо (`expected − expectedShortage`).
  return fromMilli(toMilli(counted) - (toMilli(expected ?? 0) - toMilli(expectedShortage ?? 0)));
}

// ---------- сумарні значення ----------

/** Чи відома вартість рядка («неповна», якщо частина партій без ціни). */
export function valueLabel(value: number | undefined, incomplete: boolean | undefined, t: InventoryT = UK, f: Pick<Formatter, "money"> = UK_FORMAT): string | null {
  if (value === undefined) return null;
  const money = formatMoney(value, f);
  return incomplete ? t("valueIncomplete", { value: money }) : money;
}

// ---------- ідемпотентність ----------

/** `Idempotency-Key` на відкриття форми; повторне надсилання того самого запиту використовує той самий ключ. */
export const newIdempotencyKey = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Спроба надсилання: ключ лишається, поки тіло запиту те саме (повтор після збою), і змінюється з іншим тілом (інакше `idempotency_key_reused`). */
export interface Attempt {
  hash: string;
  key: string;
}
export function nextAttempt(prev: Attempt | null, request: unknown, make: () => string = newIdempotencyKey): Attempt {
  const hash = JSON.stringify(request);
  return prev && prev.hash === hash ? prev : { hash, key: make() };
}

// ---------- помилки (§32.8) ----------

/**
 * Тексти помилок складу - `inventory.apiError.<code>`. Окремо від `errors.ts`: коди `invalid_note|invalid_reason|invalid_date|
 * invalid_range|invalid_cursor|invalid_name` мають там інший зміст (закриття закладу, нотатка дзвінка, розсилки).
 */
export function humanizeInventoryError(e: unknown, fallback?: string, t: InventoryT = UK, other: (e: unknown, fallback?: string) => string = humanizeError): string {
  if (e instanceof BeautyApiError && t.has(`apiError.${e.code}`)) return withLineHint(e, t(`apiError.${e.code}` as Parameters<InventoryT>[0]), t);
  return other(e, fallback ?? t("fallback"));
}

/** «Рядок N: …», якщо сервер вказав індекс рядка (`extras.line`, 0-based). */
function withLineHint(e: BeautyApiError, text: string, t: InventoryT): string {
  const raw = e.body?.line;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return t("lineHint", { line: raw + 1, text });
  return text;
}

export interface ShortageLine {
  line: number;
  productId: string;
  batchId?: string;
  requested: number;
  available: number;
}
/** Розбір `extras.lines` з `422 insufficient_stock`. */
export function shortageLines(e: unknown): ShortageLine[] {
  if (!(e instanceof BeautyApiError) || e.code !== "insufficient_stock") return [];
  const raw = e.body?.lines;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): ShortageLine[] => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof o.line !== "number" || typeof o.productId !== "string") return [];
    return [
      {
        line: o.line,
        productId: o.productId,
        ...(typeof o.batchId === "string" ? { batchId: o.batchId } : {}),
        requested: typeof o.requested === "number" ? o.requested : 0,
        available: typeof o.available === "number" ? o.available : 0,
      },
    ];
  });
}

// ---------- етап 2a: нестача й сальдо (§32.17) ----------

/** Облікове сальдо `quantity − shortage` (у тисячних, без похибки); може бути від'ємним. */
export const balanceOf = (quantity: number, shortage: number) => fromMilli(toMilli(quantity) - toMilli(shortage));
/** `isLow` за сальдо (§32.17): `effectiveMinStock > 0 AND balance < effectiveMinStock`. */
export const isLowBalance = (balance: number, effectiveMin: number | null) => isLow(balance, effectiveMin);

/** Залишок із сальдо: мінус завжди позначений текстом, не лише знаком чи кольором. */
export function balanceLabel(balance: number, unit: StockUnit, t: InventoryT = UK): string {
  const value = formatQuantity(balance, unit, t);
  return balance < 0 ? t("negative", { value }) : value;
}

/** Підпис руху з урахуванням `isShortage` (§32.17). */
export function movementLabel(type: MovementType, isShortage: boolean, t: InventoryT = UK): string {
  if (isShortage && type === "service_consumption") return t("movement.shortage");
  if (isShortage && (type === "receipt" || type === "transfer_in" || type === "stocktake_adjust")) return t("movement.shortageRepaid");
  return t(`movement.${type}`);
}

// ---------- етап 2a: сповіщення (§32.19) ----------

export const ALERT_KIND_LABEL: Record<AlertKind, string> = { low_stock: UK("alertKind.low_stock"), expiring: UK("alertKind.expiring"), shortage: UK("alertKind.shortage") };

/** Число для бейджа: контракт обмежує лічильник 1000, UI показує «99+» вище 99. */
export const alertBadgeText = (count: number) => (count > 99 ? "99+" : String(count));

/** Поріг сповіщення про термін (§32.20 п.4): `0` - прострочено; інакше найменший поріг ≥ днів до терміну; `null` - ще рано. */
export function daysBucketFor(days: number, thresholds: readonly number[]): number | null {
  if (days < 0) return 0;
  const fit = thresholds.filter((t) => t >= days).sort((a, b) => a - b);
  return fit[0] ?? null;
}

/** Короткий опис порогу терміну: `0` = прострочено. */
export function daysBucketLabel(bucket: number | null, t: InventoryT = UK): string {
  if (bucket === null) return "";
  if (bucket === 0) return t("alert.expired");
  return t("alert.upTo", { d: bucket });
}

/** Опис сповіщення одним рядком (без ПД; лише товар, кількості, терміни). */
export function alertSummary(a: StaffAlert, t: InventoryT = UK): string {
  const u = a.product.unit;
  switch (a.kind) {
    case "low_stock": {
      const balance = balanceLabel(a.quantity, u, t);
      return a.threshold !== null ? t("alert.lowStock", { balance, min: formatQuantity(a.threshold, u, t) }) : t("alert.balance", { balance });
    }
    case "expiring": {
      const when = a.daysBucket === 0 ? t("alert.expiredWhen") : t("alert.expiringWhen", { bucket: daysBucketLabel(a.daysBucket, t) });
      const values = { when, date: formatYmd(a.expiresOn), quantity: formatQuantity(a.quantity, u, t) };
      return a.batch?.lotNumber ? t("alert.expiringLot", { ...values, lot: a.batch.lotNumber }) : t("alert.expiring", values);
    }
    case "shortage":
      return t("alert.shortage", { quantity: formatQuantity(a.quantity, u, t) });
  }
}

// ---------- етап 2a: норми матеріалів (§32.16) ----------

export const MAX_MATERIAL_LINES = 50;
/** Товар може бути в нормі: активний і `purpose ∈ salon_use|both`. */
export const canBeNorm = (p: Pick<ProductRef, "purpose" | "isActive">) => p.isActive && p.purpose !== "sale";

export interface MaterialDraftLine {
  productId: string;
  quantity: string;
}
export interface MaterialDraftErrors {
  /** Помилка рядка за індексом. */
  lines: Record<number, string>;
  form?: string;
}
export interface MaterialDraftResult {
  lines?: { productId: string; quantity: number }[];
  errors: MaterialDraftErrors;
}

/**
 * Валідація чернетки норми (дзеркало §32.16): ≤ 50 рядків, товар обраний і не повторюється, кількість у одиниці товару.
 * Порожній набір дозволено лише для override закладу (`allowEmpty`): «у цьому закладі матеріали не списуються».
 */
export function validateMaterialDraft(draft: MaterialDraftLine[], products: Map<string, ProductRef>, allowEmpty: boolean, t: InventoryT = UK): MaterialDraftResult {
  const errors: MaterialDraftErrors = { lines: {} };
  if (draft.length === 0 && !allowEmpty) return { errors: { lines: {}, form: t("norm.empty") } };
  if (draft.length > MAX_MATERIAL_LINES) return { errors: { lines: {}, form: t("norm.tooMany", { max: MAX_MATERIAL_LINES }) } };
  const seen = new Set<string>();
  const out: { productId: string; quantity: number }[] = [];
  draft.forEach((l, i) => {
    const p = products.get(l.productId);
    if (!l.productId || !p) {
      errors.lines[i] = t("valid.pickProduct");
      return;
    }
    if (seen.has(l.productId)) {
      errors.lines[i] = t("norm.duplicate");
      return;
    }
    seen.add(l.productId);
    if (p.purpose === "sale") {
      errors.lines[i] = t("norm.saleOnly");
      return;
    }
    const q = parseQuantity(l.quantity, p.unit, {}, t);
    if (q.error !== undefined) {
      errors.lines[i] = q.error;
      return;
    }
    if (q.value > 100_000) {
      errors.lines[i] = t("norm.max");
      return;
    }
    out.push({ productId: l.productId, quantity: q.value });
  });
  if (Object.keys(errors.lines).length > 0) return { errors };
  return { lines: out, errors };
}
