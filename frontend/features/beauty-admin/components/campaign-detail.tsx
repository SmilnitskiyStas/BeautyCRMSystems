"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { canUseMarketing } from "@/features/beauty-auth/permissions";
import { downloadCsv } from "../analytics/csv";
import { useFormat, useT, type Translator } from "@/lib/i18n";
import { useMarketingErrorText } from "../use-i18n-helpers";
import { useCampaign, useCampaignCouponSummary, useCampaignStats, useCancelCampaign, usePromotions } from "../hooks/use-marketing";
import { useLocations, usePriceList } from "../hooks/use-beauty-admin";
import { STATUS_TONE, campaignStatsCsv, currencySign, isMarketingDisabled, skipLabel } from "../marketing/logic";
import type { CampaignDto, CampaignStats } from "../types";
import { CampaignWizard } from "./campaign-wizard";
import { ErrorLine, MarketingDisabledNotice, MarketingForbiddenNotice } from "./marketing-notices";
import { ModalDialog } from "./modal-dialog";
import { Badge, Card, KeyValue, KpiGrid, PageHeader, PrimaryButton, ProgressBar, QueryState, SecondaryButton, TextLink } from "./ui";

function segmentSummary(c: CampaignDto, t: Translator<"campaigns">, legal: Translator<"legal">, serviceName?: string): string {
  const s = c.segment;
  const label = s.kind === "all_consented" ? legal("segment.all_consented.label") : t(`segment.${s.kind}.label`);
  if (s.kind === "lapsed") return serviceName ? t("detail.segmentLapsedService", { label, days: s.days, service: serviceName }) : t("detail.segmentLapsed", { label, days: s.days });
  if (s.kind === "frequent") return t("detail.segmentFrequent", { label, visits: s.minVisits, days: s.periodDays });
  return label;
}

function StatsBlock({ stats, coupons }: { stats: CampaignStats; coupons?: { issued: number; redeemedActive: number; released: number; revoked: number } }) {
  const t = useT("campaigns");
  const legal = useT("legal");
  const fmt = useFormat();
  const failed = stats.byStatus.failed;
  const skippedEntries = Object.entries(stats.skipped).filter(([, n]) => n > 0);
  return (
    <div className="flex flex-col gap-4">
      <KpiGrid
        min={170}
        items={[
          { label: t("detail.recipients"), value: String(stats.recipients), note: t("detail.recipientsNote") },
          { label: t("detail.sent"), value: String(stats.byStatus.sent), note: t("detail.pendingNote", { count: stats.byStatus.pending + stats.byStatus.queued }) },
          {
            label: t("detail.failed"),
            value: String(failed),
            note: failed > 0 ? t("detail.failedNote", { blocked: stats.failed.botBlocked, chat: stats.failed.chatNotFound, other: stats.failed.other }) : t("detail.failedNone"),
          },
          { label: t("detail.skipped"), value: String(stats.byStatus.skipped), note: t("detail.skippedNote") },
          { label: t("detail.clicks"), value: String(stats.clicks), note: t("detail.clicksNote") },
          { label: t("detail.bookings"), value: String(stats.bookings), note: t("detail.bookingsNote", { count: stats.bookingsWithCoupon }) },
          { label: t("detail.redemptions"), value: String(stats.couponRedemptionsActive), note: t("detail.redemptionsNote") },
          { label: t("detail.revenue"), value: fmt.money(stats.revenue), note: t("detail.revenueNote") },
          { label: legal("campaign.unsubscribed"), value: String(stats.unsubscribedAfter), note: legal("campaign.unsubscribedNote") },
        ]}
      />
      {skippedEntries.length > 0 ? (
        <ul aria-label={t("detail.skippedAria")} className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {skippedEntries.map(([k, n]) => (
            <li key={k} className="flex justify-between gap-3 border-t border-(--line) pt-1.5">
              <span>{skipLabel(k, t, legal)}</span>
              <strong>{n}</strong>
            </li>
          ))}
        </ul>
      ) : null}
      {coupons ? (
        <p data-testid="coupon-summary" className="m-0 text-sm text-(--muted)">
          {t("detail.couponSummary", { issued: coupons.issued, used: coupons.redeemedActive, released: coupons.released, revoked: coupons.revoked })}
        </p>
      ) : null}
      <p data-testid="viewed-note" className="m-0 rounded-xl bg-(--page) p-3 text-[13px] text-(--muted)">
        {t("detail.viewedNote")}
      </p>
    </div>
  );
}

/** `/beauty/campaigns/{id}`: чернетка відкривається в майстрі, решта - статус, прогрес і статистика (§26.11.5). */
export function CampaignDetailScreen({ id }: { id: string }) {
  const { user } = useAuth();
  const allowed = canUseMarketing(user);
  const q = useCampaign(id, allowed);
  const promos = usePromotions(allowed);
  const locations = useLocations(allowed);
  const services = usePriceList();
  const c = q.data;
  const stats = useCampaignStats(id, c?.status, allowed);
  const summary = useCampaignCouponSummary(id, allowed && !!c && c.status !== "draft" && c.couponMode !== "none");
  const cancel = useCancelCampaign();
  const [askCancel, setAskCancel] = useState(false);
  const t = useT("campaigns");
  const legal = useT("legal");
  const fmt = useFormat();
  const errorText = useMarketingErrorText();

  if (!allowed) return <MarketingForbiddenNotice />;
  if (q.isError && isMarketingDisabled(q.error)) {
    return (
      <>
        <TextLink href="/beauty/campaigns">{t("backToAll")}</TextLink>
        <MarketingDisabledNotice />
      </>
    );
  }
  if (q.isError && q.error instanceof BeautyApiError && q.error.status === 404) {
    return (
      <>
        <TextLink href="/beauty/campaigns">{t("backToAll")}</TextLink>
        <Card><p role="alert" className="m-0 text-sm">{t("detail.notFound")}</p></Card>
      </>
    );
  }
  if (c?.status === "draft") return <CampaignWizard campaign={c} />;

  const promo = promos.data?.find((p) => p.id === c?.promotionId);
  const serviceName = services.data?.find((s) => s.serviceId === c?.segment.serviceId)?.name;
  const sent = stats.data?.byStatus.sent ?? 0;
  const total = c?.recipientsTotal ?? stats.data?.recipients ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
  const cancellable = c?.status === "scheduled" || c?.status === "sending";

  return (
    <>
      <TextLink href="/beauty/campaigns">{t("backToAll")}</TextLink>
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {c ? (
          <>
            <PageHeader
              title={c.name}
              subtitle={
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS_TONE[c.status]}>
                    <span data-testid="campaign-status">{t(`status.${c.status}`)}</span>
                  </Badge>
                  <span>{t(`type.${c.type}`)}</span>
                </span>
              }
              actions={
                cancellable ? <SecondaryButton onClick={() => setAskCancel(true)}>{t("detail.cancelCampaign")}</SecondaryButton> : null
              }
            />

            <div className="flex flex-wrap items-start gap-6">
              <Card className="flex flex-[1_1_340px] flex-col gap-2.5">
                <h2 className="text-lg font-semibold">{t("detail.about")}</h2>
                <KeyValue label={t("promo")} value={promo?.name ?? (c.type === "news" ? t("detail.newsNoPromo") : "—")} />
                <KeyValue label={t("detail.audience")} value={segmentSummary(c, t, legal, serviceName)} />
                <KeyValue label={t("location")} value={c.locationId ? (locations.data?.find((l) => l.id === c.locationId)?.name ?? "—") : t("allLocations")} />
                <KeyValue label={t("coupon")} value={t(`detail.couponMode.${c.couponMode}`)} />
                {c.scheduledAt ? <KeyValue label={c.status === "scheduled" ? t("detail.start") : t("detail.scheduledFor")} value={fmt.dateTime(c.scheduledAt)} /> : null}
                {c.startedAt ? <KeyValue label={t("detail.startedAt")} value={fmt.dateTime(c.startedAt)} /> : null}
                {c.finishedAt ? <KeyValue label={t("detail.finishedAt")} value={fmt.dateTime(c.finishedAt)} /> : null}
                {c.confirmedAt ? <KeyValue label={t("detail.confirmedBy")} value={`${c.confirmedBy?.name ?? "—"}, ${fmt.dateTime(c.confirmedAt)}`} /> : null}
                {c.cancelledAt ? <KeyValue label={t("detail.cancelledBy")} value={`${c.cancelledBy?.name ?? "—"}, ${fmt.dateTime(c.cancelledAt)}`} /> : null}
                <div className="text-[13px] font-semibold text-(--muted)">{t("detail.template")}</div>
                <div className="whitespace-pre-wrap break-words rounded-xl bg-(--page) p-3 text-sm">{c.template}</div>
              </Card>

              <Card className="flex flex-[999_1_480px] flex-col gap-4">
                <h2 className="text-lg font-semibold">{t("detail.progressTitle")}</h2>
                {total > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-sm">
                      <span aria-live="polite" data-testid="progress-text">{t("detail.progress", { sent, total })}</span>
                      <span>{pct}%</span>
                    </div>
                    <ProgressBar pct={pct} />
                  </div>
                ) : null}
                {stats.isPending && stats.fetchStatus !== "idle" ? <div role="status" className="text-sm text-(--muted)">{t("detail.statsLoading")}</div> : null}
                {stats.isError ? <ErrorLine error={stats.error} fallback={t("detail.statsError")} onRetry={() => stats.refetch()} /> : null}
                {stats.data ? (
                  <>
                    <StatsBlock stats={stats.data} coupons={c.couponMode !== "none" ? summary.data : undefined} />
                    <div>
                      <SecondaryButton onClick={() => downloadCsv(campaignStatsCsv(c, stats.data!, c.couponMode !== "none" ? summary.data : undefined, { t, legal, currency: currencySign(fmt) }))}>
                        {t("detail.csv")}
                      </SecondaryButton>
                    </div>
                  </>
                ) : null}
              </Card>
            </div>

            {cancel.isError && !askCancel ? <ErrorLine error={cancel.error} /> : null}
            {cancel.isSuccess ? (
              <p role="status" className="m-0 rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">{t("detail.cancelled")}</p>
            ) : null}

            {askCancel ? (
              <ModalDialog
                title={t("detail.cancelTitle")}
                busy={cancel.isPending}
                onClose={() => setAskCancel(false)}
                actions={
                  <>
                    <PrimaryButton
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(id, { onSuccess: () => setAskCancel(false) })}
                    >
                      {cancel.isPending ? t("detail.cancelling") : t("detail.cancelCampaign")}
                    </PrimaryButton>
                    <SecondaryButton disabled={cancel.isPending} onClick={() => setAskCancel(false)}>{t("detail.keep")}</SecondaryButton>
                  </>
                }
              >
                <p className="m-0">{t("detail.cancelText")}</p>
                {cancel.isError ? <p role="alert" className="m-0 text-[#8A1F1F]">{errorText.marketing(cancel.error)}</p> : null}
              </ModalDialog>
            ) : null}
          </>
        ) : null}
      </QueryState>
    </>
  );
}
