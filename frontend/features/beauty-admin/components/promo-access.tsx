"use client";

import { useId, useState } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useMarketingErrorText } from "../use-i18n-helpers";
import { usePromotions, useRevokeCoupon, useSharedCoupons } from "../hooks/use-marketing";
import { dmy, formatDiscount, isMarketingDisabled } from "../marketing/logic";
import type { PromoAccess } from "../types";
import { ErrorLine } from "./marketing-notices";
import { ModalDialog } from "./modal-dialog";
import { Badge, Card, EmptyState, FIELD_INPUT, FIELD_LABEL, PrimaryButton, SecondaryButton, Table, TD } from "./ui";

export interface AccessValue {
  access: PromoAccess;
  code: string;
  maxUses: string;
  from: string;
  to: string;
}

/** Поле «Доступ» акції (§26.6, §26.12) + загальний код: код, ліміт використань, строк. */
export function AccessFields({
  value,
  onChange,
  errors,
  marketingOn,
}: {
  value: AccessValue;
  onChange: (v: AccessValue) => void;
  errors: { code?: string; maxUses?: string; period?: string };
  marketingOn: boolean;
}) {
  const t = useT("promos");
  const ids = { code: useId(), max: useId(), from: useId(), to: useId() };
  const set = (patch: Partial<AccessValue>) => onChange({ ...value, ...patch });
  return (
    <>
      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className={`${FIELD_LABEL} mb-2 p-0`}>{t("access.title")}</legend>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
          <input type="radio" name="promo-access" checked={value.access === "public"} onChange={() => set({ access: "public" })} className="mt-1" />
          <span className="flex flex-col">
            <span className="font-semibold">{t("forAll")}</span>
            <span className="text-[13px] text-(--muted)">{t("access.publicHint")}</span>
          </span>
        </label>
        {marketingOn ? (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
            <input type="radio" name="promo-access" checked={value.access === "code_only"} onChange={() => set({ access: "code_only" })} className="mt-1" />
            <span className="flex flex-col">
              <span className="font-semibold">{t("access.codeOnly")}</span>
              <span className="text-[13px] text-(--muted)">{t("access.codeOnlyHint")}</span>
            </span>
          </label>
        ) : (
          <p data-testid="code-only-unavailable" className="m-0 text-[13px] text-(--muted)">
            {t("access.unavailable")}
          </p>
        )}
      </fieldset>

      {value.access === "code_only" && marketingOn ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-xl border border-(--line-strong) p-3.5">
          <legend className={`${FIELD_LABEL} px-1`}>{t("access.shared")}</legend>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.code} className={FIELD_LABEL}>{t("codes.code")}</label>
            <input
              id={ids.code}
              type="text"
              autoComplete="off"
              maxLength={20}
              value={value.code}
              onChange={(e) => set({ code: e.target.value.toUpperCase() })}
              aria-invalid={errors.code ? "true" : "false"}
              aria-describedby={errors.code ? `${ids.code}-e` : undefined}
              className={FIELD_INPUT}
            />
            {errors.code ? <span id={`${ids.code}-e`} className="text-[13px] text-[#8A1F1F]">{errors.code}</span> : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.max} className={FIELD_LABEL}>{t("codes.maxUses")}</label>
            <input
              id={ids.max}
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              value={value.maxUses}
              onChange={(e) => set({ maxUses: e.target.value })}
              aria-invalid={errors.maxUses ? "true" : "false"}
              className={FIELD_INPUT}
            />
            {errors.maxUses ? <span className="text-[13px] text-[#8A1F1F]">{errors.maxUses}</span> : null}
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="flex min-w-[140px] flex-1 flex-col gap-1.5">
              <label htmlFor={ids.from} className={FIELD_LABEL}>{t("codes.from")}</label>
              <input id={ids.from} type="date" value={value.from} onChange={(e) => set({ from: e.target.value })} className={FIELD_INPUT} />
            </div>
            <div className="flex min-w-[140px] flex-1 flex-col gap-1.5">
              <label htmlFor={ids.to} className={FIELD_LABEL}>{t("codes.to")}</label>
              <input id={ids.to} type="date" value={value.to} onChange={(e) => set({ to: e.target.value })} className={FIELD_INPUT} />
            </div>
          </div>
          {errors.period ? <span role="alert" className="text-[13px] text-[#8A1F1F]">{errors.period}</span> : null}
          <p className="m-0 text-[13px] text-(--muted)">{t("access.personal")}</p>
        </fieldset>
      ) : null}
    </>
  );
}

/** «Мої акції»: доступ, активні розсилки та перехід у майстер розсилки з вибраною акцією. */
export function PromotionsCard({ marketingOn }: { marketingOn: boolean }) {
  const t = useT("promos");
  const fmt = useFormat();
  const q = usePromotions();
  const list = q.data ?? [];
  const inCampaign = list.some((p) => p.activeCampaigns > 0);
  return (
    <Card as="div" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("mine")}</h2>
      {q.isPending ? <div role="status" className="text-sm text-(--muted)">{t("loading")}</div> : null}
      {q.isError && !isMarketingDisabled(q.error) ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : null}
      {q.isSuccess && list.length === 0 ? <EmptyState>{t("emptyShort")}</EmptyState> : null}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {list.map((p) => (
          <li key={p.id} data-testid="promotion-item" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--line) p-3.5">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                {p.name}
                {p.access === "code_only" ? <Badge tone="vip">{t("codeOnly")}</Badge> : null}
                {p.activeCampaigns > 0 ? <Badge tone="now">{t("activeCampaign")}</Badge> : null}
                {!p.isActive ? <Badge tone="neutral">{t("off")}</Badge> : null}
              </span>
              <span className="text-[13px] text-(--muted)">
                {p.discountType === "percent" ? formatDiscount(p.discountType, p.discountValue) : fmt.money(p.discountValue)} · {p.startsAt && p.endsAt ? fmt.dateRange(p.startsAt.slice(0, 10), p.endsAt.slice(0, 10)) : p.endsAt ? t("period.until", { date: dmy(p.endsAt) }) : t("period.unlimited")}
              </span>
            </div>
            {marketingOn && p.isActive ? <PrimaryButton href={`/beauty/campaigns/new?promotionId=${encodeURIComponent(p.id)}`} aria-label={t("sendAria", { name: p.name })}>{t("send")}</PrimaryButton> : null}
          </li>
        ))}
      </ul>
      {inCampaign ? (
        <p data-testid="promotion-in-campaign-note" className="m-0 rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-[13px] text-[#5C3900]">
          {t("inCampaignNote")}
        </p>
      ) : null}
    </Card>
  );
}

/** «Коди»: загальні коди акцій - строк, лічильник використань, відкликання (за підтвердженням). */
export function CodesCard() {
  const t = useT("promos");
  const common = useT("common");
  const errorText = useMarketingErrorText();
  const coupons = useSharedCoupons();
  const promos = usePromotions();
  const revoke = useRevokeCoupon();
  const [target, setTarget] = useState<{ id: string; code: string } | null>(null);
  if (coupons.isError && isMarketingDisabled(coupons.error)) return null;
  const list = coupons.data ?? [];
  if (coupons.isSuccess && list.length === 0) return null;
  return (
    <Card as="div" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("tab.codes")}</h2>
      {coupons.isPending ? <div role="status" className="text-sm text-(--muted)">{t("loading")}</div> : null}
      {coupons.isError ? <ErrorLine error={coupons.error} onRetry={() => coupons.refetch()} /> : null}
      {list.length > 0 ? (
        <Table headers={[t("col.code"), t("col.promo"), t("col.validTo"), t("col.used"), t("col.status"), ""]} minWidth={560}>
          {list.map((c) => (
            <tr key={c.id} data-testid="coupon-row" className="border-t border-(--line)">
              <td className={`${TD} font-semibold`}>{c.code}</td>
              <td className={`${TD} text-(--muted)`}>{promos.data?.find((p) => p.id === c.promotionId)?.name ?? "—"}</td>
              <td className={TD}>{dmy(c.validTo, undefined, true)}</td>
              <td className={TD}>{c.usesCount}{c.maxUses ? ` / ${c.maxUses}` : ""}</td>
              <td className={TD}><Badge tone={c.status === "active" ? "ok" : "neutral"}>{c.status === "active" ? t("coupon.active") : t("coupon.revoked")}</Badge></td>
              <td className={TD}>
                {c.status === "active" ? <SecondaryButton aria-label={t("codes.revokeAria", { code: c.code })} onClick={() => setTarget({ id: c.id, code: c.code })}>{t("codes.revoke")}</SecondaryButton> : null}
              </td>
            </tr>
          ))}
        </Table>
      ) : null}
      {target ? (
        <ModalDialog
          title={t("codes.revokeTitle", { code: target.code })}
          busy={revoke.isPending}
          onClose={() => setTarget(null)}
          actions={
            <>
              <PrimaryButton disabled={revoke.isPending} onClick={() => revoke.mutate(target.id, { onSuccess: () => setTarget(null) })}>
                {revoke.isPending ? t("codes.revoking") : t("codes.revoke")}
              </PrimaryButton>
              <SecondaryButton disabled={revoke.isPending} onClick={() => setTarget(null)}>{common("actions.cancel")}</SecondaryButton>
            </>
          }
        >
          <p className="m-0">{t("codes.revokeText")}</p>
          {revoke.isError ? <p role="alert" className="m-0 text-[#8A1F1F]">{errorText.marketing(revoke.error)}</p> : null}
        </ModalDialog>
      ) : null}
    </Card>
  );
}
