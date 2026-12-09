"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canUseMarketing } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { useCampaigns } from "../hooks/use-marketing";
import { CAMPAIGN_STATUSES, STATUS_TONE, isMarketingDisabled } from "../marketing/logic";
import type { CampaignStatus } from "../types";
import { ErrorLine, MarketingDisabledNotice, MarketingForbiddenNotice } from "./marketing-notices";
import { Badge, Card, EmptyState, PrimaryButton, PageHeader, RowLink, SecondaryButton, Table, TD, Tabs } from "./ui";

type Filter = CampaignStatus | "all";

/** `/beauty/campaigns` (§26.12): список розсилок зі статусами; специфікація - лише owner/admin. */
export function CampaignsScreen() {
  const { user } = useAuth();
  const allowed = canUseMarketing(user);
  const [filter, setFilter] = useState<Filter>("all");
  const q = useCampaigns(filter, allowed);
  const t = useT("campaigns");
  const legal = useT("legal");
  const fmt = useFormat();

  if (!allowed) return <MarketingForbiddenNotice />;
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={t("list.title")} subtitle={legal("campaign.listSubtitle")} actions={q.isError && isMarketingDisabled(q.error) ? null : <PrimaryButton href="/beauty/campaigns/new">{t("list.new")}</PrimaryButton>} />
      {q.isError && isMarketingDisabled(q.error) ? (
        <MarketingDisabledNotice />
      ) : (
        <Card className="flex flex-col gap-4">
          <Tabs
            value={filter}
            onChange={setFilter}
            tabs={[{ id: "all" as Filter, label: t("list.all") }, ...CAMPAIGN_STATUSES.map((s) => ({ id: s as Filter, label: t(`status.${s}`) }))]}
          />
          {q.isPending ? (
            <div role="status" aria-live="polite" className="text-sm text-(--muted)">
              {t("loading")}
            </div>
          ) : q.isError ? (
            <ErrorLine error={q.error} fallback={t("list.loadError")} onRetry={() => q.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState>
              {filter === "all" ? t("list.empty") : t("list.emptyFiltered")}
            </EmptyState>
          ) : (
            <>
              <Table headers={[t("list.col.name"), t("list.col.promo"), t("list.col.status"), t("list.col.recipients"), t("list.col.sent"), t("list.col.date")]} minWidth={640}>
                {items.map((c) => (
                  <tr key={c.id} data-testid="campaign-row" className="border-t border-(--line)">
                    <td className={`${TD} font-semibold`}>
                      <RowLink href={`/beauty/campaigns/${c.id}`}>{c.name}</RowLink>
                    </td>
                    <td className={`${TD} text-(--muted)`}>{c.promotion?.name ?? (c.type === "news" ? t("type.news") : "—")}</td>
                    <td className={TD}>
                      <Badge tone={STATUS_TONE[c.status]}>{t(`status.${c.status}`)}</Badge>
                    </td>
                    <td className={TD}>{c.recipientsTotal ?? "—"}</td>
                    <td className={TD}>{c.status === "draft" || c.status === "scheduled" ? "—" : c.sent}</td>
                    <td className={`${TD} text-(--muted)`}>{fmt.dateTime(c.scheduledAt ?? c.createdAt)}</td>
                  </tr>
                ))}
              </Table>
              {q.hasNextPage ? (
                <div>
                  <SecondaryButton disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                    {q.isFetchingNextPage ? t("list.loadingMore") : t("list.more")}
                  </SecondaryButton>
                </div>
              ) : null}
            </>
          )}
        </Card>
      )}
    </>
  );
}
