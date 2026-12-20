"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canManageInventory } from "@/features/beauty-auth/permissions";
import { useFormat, useLocale, useT } from "@/lib/i18n";
import { useInventoryText } from "../use-i18n-helpers";
import { useCancelProductOrder, useFulfillProductOrder, useProductOrder, useProductOrders, useReconcileProductOrderPayment } from "../hooks/use-product-orders";
import { isYmd } from "../inventory/logic";
import {
  CANCEL_REASON_MAX,
  ORDER_STATUS_FILTERS,
  ORDER_STATUS_VIEW,
  cancelButtonLabel,
  cancelExplanation,
  closeReasonLabel,
  customerPhone,
  humanizeOrderError,
  orderActions,
  orderIndicators,
  orderLineQuantity,
  orderMoney,
  orderNumberLabel,
  orderSizeLabel,
  orderStatusLabel,
  orderTotalLabel,
  parseOrderNumber,
  phoneAriaLabel,
  validateCancelReason,
  type ProductOrder,
  type ProductOrderCustomer,
  type ProductOrderStatusFilter,
  type ProductOrderSummary,
} from "../inventory/orders";
import type { InventoryScope } from "../inventory/types";
import { InputField, InventoryPage, LoadMore, LocationChips } from "./inventory-parts";
import { ModalDialog } from "./modal-dialog";
import { Badge, Card, Chip, EmptyState, FIELD_INPUT, FIELD_LABEL, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";

const ERROR_BOX = "rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]";

/** Телефон: повний або маска від сервера; для скрінрідера маска озвучується словами. */
export function OrderPhone({ customer }: { customer: Pick<ProductOrderCustomer, "phone" | "phoneMasked"> }) {
  const t = useT("productOrders");
  const p = customerPhone(customer);
  const label = phoneAriaLabel(customer, t);
  if (!label) return <span>{p.text}</span>;
  return (
    <span data-testid="order-phone-masked">
      <span aria-hidden="true">{p.text}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Статус словами + індикатори «оплата/повернення в процесі» (колір - не єдиний сигнал). */
export function OrderStatusBadges({ order }: { order: Pick<ProductOrderSummary, "status" | "paymentInProgress" | "refundInProgress"> }) {
  const t = useT("productOrders");
  return (
    <span className="flex flex-col items-start gap-1.5">
      <Badge tone={ORDER_STATUS_VIEW[order.status].tone}>{orderStatusLabel(order.status, t)}</Badge>
      {orderIndicators(order, t).map((i) => (
        <Badge key={i} tone="wait">
          {i}
        </Badge>
      ))}
    </span>
  );
}

// ---------- деталі ----------

type Mode = "view" | "fulfill" | "cancel";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[150px_1fr] sm:gap-3">
      <dt className="text-[13px] font-semibold text-(--muted)">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

function OrderDetails({ order, tz }: { order: ProductOrder; tz?: string }) {
  const t = useT("productOrders");
  const inv = useInventoryText();
  const at = (v: string | null) => (v ? inv.fmt.dateTime(v, tz) : null);
  const money = (n: number) => inv.money(n, order.currency);
  const reason = closeReasonLabel(order.closeReason, t);
  return (
    <>
      <dl className="m-0 flex flex-col gap-2">
        <Row label={t("details.status")}>
          <OrderStatusBadges order={order} />
        </Row>
        <Row label={t("details.location")}>{order.location.name}</Row>
        <Row label={t("details.client")}>
          {order.customer.name || "—"}, <OrderPhone customer={order.customer} />
        </Row>
        <Row label={t("details.created")}>
          {at(order.createdAt)}
          <span className="text-(--muted)"> · {t(`source.${order.source}`)}</span>
        </Row>
        {order.reservationExpiresAt ? <Row label={t("details.reservedUntil")}>{at(order.reservationExpiresAt)}</Row> : null}
        <Row label={t("details.payment")}>
          {order.payment ? t("details.attempts", { status: t(`payment.${order.payment.status}`), count: order.payment.attempts }) : t("details.noPayment")}
          {order.paidAt ? <span className="text-(--muted)"> · {at(order.paidAt)}</span> : null}
        </Row>
        {order.fulfilledAt ? (
          <Row label={t("details.fulfilled")}>
            {at(order.fulfilledAt)}
            {order.fulfilledBy ? `, ${order.fulfilledBy.name}` : ""}
          </Row>
        ) : null}
        {order.closedAt ? (
          <Row label={t("details.closed")}>
            {at(order.closedAt)}
            {reason ? ` · ${reason}` : ""}
            {order.cancelledBy ? `, ${order.cancelledBy.name}` : ""}
          </Row>
        ) : null}
        {order.refundAmount !== null && order.refundAmount > 0 ? <Row label={t("details.refunded")}>{money(order.refundAmount)}</Row> : null}
        {order.cancelNote ? <Row label={t("details.note")}>{order.cancelNote}</Row> : null}
      </dl>
      <Table caption={t("details.linesCaption", { number: orderNumberLabel(order.number) })} headers={[t("details.product"), t("details.quantity"), t("details.price"), t("details.sum")]} minWidth={420}>
        {order.lines.map((l, i) => (
          <tr key={`${l.product.id}-${i}`} className="border-t border-(--line)">
            <th scope="row" className={`${TD} text-left font-semibold`}>
              {l.name}
            </th>
            <td className={`${TD} whitespace-nowrap`}>{orderLineQuantity(l, inv.t)}</td>
            <td className={`${TD} whitespace-nowrap`}>{money(l.unitPrice)}</td>
            <td className={`${TD} whitespace-nowrap`}>{money(l.lineTotal)}</td>
          </tr>
        ))}
      </Table>
      <p className="m-0 text-right text-[15px] font-semibold">{t("details.total", { total: orderTotalLabel(order, inv.locale) })}</p>
    </>
  );
}

function OrderDialog({ summary, scope, onClose }: { summary: ProductOrderSummary; scope: InventoryScope; onClose: () => void }) {
  const t = useT("productOrders");
  const inv = useInventoryText();
  const locale = useLocale();
  const { user } = useAuth();
  const q = useProductOrder(summary.id);
  const fulfill = useFulfillProductOrder();
  const cancel = useCancelProductOrder();
  const reconcile = useReconcileProductOrderPayment();
  const [mode, setMode] = useState<Mode>("view");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();

  const order = q.data;
  const loc = scope.locations.find((l) => l.id === (order ?? summary).location.id);
  const actions = order ? orderActions(order, canManageInventory(user) && loc?.canManage === true) : null;
  const busy = fulfill.isPending || cancel.isPending || reconcile.isPending;
  const reasonError = validateCancelReason(reason, t);

  const fail = (e: unknown) => {
    setError(humanizeOrderError(e, undefined, t, inv.error));
    setNote("");
    setMode("view");
  };
  const doFulfill = () => {
    setError(null);
    fulfill.mutate(summary.id, {
      onSuccess: () => {
        setNote(t("dialog.fulfilled", { number: orderNumberLabel(summary.number) }));
        setMode("view");
      },
      onError: fail,
    });
  };
  const doCancel = () => {
    if (reasonError) return;
    setError(null);
    cancel.mutate(
      { id: summary.id, ...(reason.trim() ? { reason: reason.trim() } : {}) },
      {
        onSuccess: (r) => {
          setNote(r.refundAmount > 0 ? t("dialog.cancelledRefund", { total: orderMoney(r.refundAmount, summary.currency, locale) }) : t("dialog.cancelled"));
          setMode("view");
          setReason("");
        },
        onError: fail,
      },
    );
  };
  const doReconcile = () => {
    setError(null);
    reconcile.mutate(summary.id, {
      onSuccess: (o) => setNote(o.status === "paid" ? t("dialog.paymentConfirmed") : t("dialog.paymentChecked", { status: orderStatusLabel(o.status, t) })),
      onError: fail,
    });
  };

  const footer =
    mode === "fulfill" && order ? (
      <>
        <PrimaryButton onClick={doFulfill} disabled={busy}>
          {fulfill.isPending ? t("dialog.fulfilling") : t("dialog.confirmFulfill")}
        </PrimaryButton>
        <SecondaryButton onClick={() => setMode("view")} disabled={busy}>
          {t("dialog.back")}
        </SecondaryButton>
      </>
    ) : mode === "cancel" && order ? (
      <>
        <PrimaryButton onClick={doCancel} disabled={busy || reasonError !== null}>
          {cancel.isPending ? t("dialog.cancelling") : cancelButtonLabel(order, t, locale)}
        </PrimaryButton>
        <SecondaryButton onClick={() => setMode("view")} disabled={busy}>
          {t("dialog.back")}
        </SecondaryButton>
      </>
    ) : (
      <>
        {actions?.fulfill ? <PrimaryButton onClick={() => (setError(null), setNote(""), setMode("fulfill"))}>{t("dialog.fulfill")}</PrimaryButton> : null}
        {actions?.reconcile ? (
          <SecondaryButton onClick={doReconcile} disabled={busy}>
            {reconcile.isPending ? t("dialog.checking") : t("dialog.checkPayment")}
          </SecondaryButton>
        ) : null}
        {actions?.cancel ? <SecondaryButton onClick={() => (setError(null), setNote(""), setMode("cancel"))}>{t("dialog.cancel")}</SecondaryButton> : null}
        <SecondaryButton onClick={onClose} disabled={busy}>
          {t("dialog.close")}
        </SecondaryButton>
      </>
    );

  return (
    <ModalDialog title={t("dialog.title", { number: orderNumberLabel(summary.number) })} onClose={onClose} busy={busy} actions={footer}>
      <p role="status" className="m-0 text-sm font-semibold text-[#145A32] empty:hidden">
        {note}
      </p>
      {error ? (
        <p role="alert" className={ERROR_BOX}>
          {error}
        </p>
      ) : null}
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {order ? (
          <>
            {mode === "fulfill" ? (
              <p className="m-0 rounded-xl bg-(--tint) px-3.5 py-2.5">{t("dialog.fulfillText", { name: order.customer.name || t("dialog.clientFallback") })}</p>
            ) : null}
            {mode === "cancel" ? (
              <div className="flex flex-col gap-2">
                <p className="m-0 rounded-xl bg-(--tint) px-3.5 py-2.5">{cancelExplanation(order, t, locale)}</p>
                <label htmlFor={reasonId} className={FIELD_LABEL}>
                  {t("dialog.reason")}
                </label>
                <textarea
                  id={reasonId}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  aria-invalid={reasonError ? true : undefined}
                  aria-describedby={`${reasonId}-hint`}
                  className={`${FIELD_INPUT} py-2 aria-[invalid=true]:border-[#8A1F1F]`}
                />
                <p id={`${reasonId}-hint`} className={`m-0 text-[13px] ${reasonError ? "text-[#8A1F1F]" : "text-(--muted)"}`}>
                  {reasonError ?? t("dialog.reasonHint", { max: CANCEL_REASON_MAX, count: reason.trim().length })}
                </p>
              </div>
            ) : null}
            {mode === "view" && order.paymentInProgress ? (
              <p className="m-0 rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-[#7A4B00]">{t("dialog.paymentPending")}</p>
            ) : null}
            <OrderDetails order={order} tz={loc?.timezone} />
          </>
        ) : null}
      </QueryState>
    </ModalDialog>
  );
}

// ---------- список ----------

function OrdersList({
  status,
  locationId,
  from,
  to,
  number,
  scope,
  enabled,
}: {
  status: ProductOrderStatusFilter;
  locationId: string | null;
  from: string;
  to: string;
  number: number | null;
  scope: InventoryScope;
  enabled: boolean;
}) {
  const t = useT("productOrders");
  const locale = useLocale();
  const fmt = useFormat();
  const q = useProductOrders(
    {
      status,
      ...(locationId ? { locationId } : {}),
      ...(from ? { from: `${from}T00:00:00Z` } : {}),
      ...(to ? { to: `${to}T23:59:59Z` } : {}),
      ...(number !== null ? { number } : {}),
      take: 50,
    },
    enabled,
  );
  // Діалог тримає знімок рядка: після дії список перезавантажується і замовлення може зникнути з фільтра.
  const [dialog, setDialog] = useState<ProductOrderSummary | null>(null);

  return (
    <>
      <QueryState isPending={q.isPending && enabled} isError={q.isError} onRetry={() => q.refetch()}>
        {q.items.length === 0 ? (
          <Card>
            <EmptyState>
              {number !== null ? t("list.notFound", { number: orderNumberLabel(number) }) : status === "open" ? t("list.emptyOpen") : t("list.empty")}
            </EmptyState>
          </Card>
        ) : (
          <Card>
            <Table caption={t("list.caption")} headers={["№", t("list.date"), t("details.location"), t("details.client"), t("list.positions"), t("details.sum"), t("details.status")]} minWidth={900}>
              {q.items.map((o) => (
                <tr key={o.id} data-testid="order-row" className={`border-t border-(--line) align-top ${o.status === "paid" ? "bg-[#F3F6FF]" : ""}`}>
                  <th scope="row" className={`${TD} text-left font-semibold whitespace-nowrap`}>
                    <button
                      type="button"
                      onClick={() => setDialog(o)}
                      aria-label={t("list.openAria", { number: orderNumberLabel(o.number) })}
                      className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-(--accent) underline"
                    >
                      {orderNumberLabel(o.number)}
                    </button>
                  </th>
                  <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(o.createdAt, scope.locations.find((l) => l.id === o.location.id)?.timezone)}</td>
                  <td className={TD}>{o.location.name}</td>
                  <td className={TD}>
                    {o.customer.name || "—"}
                    <span className="block text-[13px] text-(--muted)">
                      <OrderPhone customer={o.customer} />
                    </span>
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>{orderSizeLabel(o, t)}</td>
                  <td className={`${TD} whitespace-nowrap font-semibold`}>{orderTotalLabel(o, locale)}</td>
                  <td className={TD}>
                    <OrderStatusBadges order={o} />
                  </td>
                </tr>
              ))}
            </Table>
            <div className="mt-3">
              <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={q.items.length} />
            </div>
          </Card>
        )}
      </QueryState>
      {dialog ? <OrderDialog summary={dialog} scope={scope} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** `/beauty/inventory/orders` (§33.13): замовлення товарів клієнтами - видача, скасування з поверненням, перевірка оплати. */
export function InventoryOrdersScreen() {
  const t = useT("productOrders");
  const inventory = useT("inventory");
  const [status, setStatus] = useState<ProductOrderStatusFilter>("open");
  const [location, setLocation] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [draft, setDraft] = useState("");
  const [number, setNumber] = useState<number | null>(null);
  const [numberError, setNumberError] = useState<string | undefined>();
  const rangeOk = (from === "" || isYmd(from)) && (to === "" || isYmd(to)) && !(from && to && from > to);

  const search = (e: FormEvent) => {
    e.preventDefault();
    const n = parseOrderNumber(draft);
    if (n === "invalid") {
      setNumberError(t("search.numberError"));
      return;
    }
    setNumberError(undefined);
    setNumber(n);
  };
  const reset = () => {
    setDraft("");
    setNumber(null);
    setNumberError(undefined);
  };

  return (
    <InventoryPage title={t("title")} subtitle={t("subtitle")}>
      {(scope) => (
        <>
          <LocationChips locations={scope.locations} value={location} onChange={setLocation} />
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("search.statusGroup")}>
            {ORDER_STATUS_FILTERS.map((f) => (
              <Chip key={f.id} pressed={status === f.id} onClick={() => setStatus(f.id)} variant="soft">
                {t(`filter.${f.id}`)}
              </Chip>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <InputField label={t("search.from")} type="date" value={from} onChange={setFrom} />
            <InputField label={t("search.to")} type="date" value={to} onChange={setTo} error={rangeOk ? undefined : inventory("shared.badDates")} hint={inventory("shared.last30")} />
            <form onSubmit={search} role="search" aria-label={t("search.aria")} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <InputField label={t("search.number")} value={draft} onChange={setDraft} inputMode="numeric" error={numberError} hint={t("search.hint")} />
              </div>
              <SecondaryButton type="submit">{t("search.find")}</SecondaryButton>
              {number !== null || draft ? (
                <SecondaryButton type="button" onClick={reset}>
                  {t("search.reset")}
                </SecondaryButton>
              ) : null}
            </form>
          </div>
          <OrdersList key={`${status}|${location}|${from}|${to}|${number}`} status={status} locationId={location} from={from} to={to} number={number} scope={scope} enabled={rangeOk} />
        </>
      )}
    </InventoryPage>
  );
}
