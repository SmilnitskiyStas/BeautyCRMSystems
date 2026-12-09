"use client";

import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useLocale, useT } from "@/lib/i18n";
import { INTL_LOCALE } from "@/lib/i18n/config";
import { useAccessAudit } from "../hooks/use-team";
import { auditLabel } from "../team/logic";
import { ChangeList } from "./access-dialogs";
import { Card, EmptyState, QueryState, SecondaryButton } from "./ui";

/** Журнал змін доступів (лише директор, §30.9.6): без ПІІ клієнтів; сторінки за курсором. */
export function AccessAudit({ userId = null }: { userId?: string | null }) {
  const t = useT("team");
  const locale = useLocale();
  const errorText = useErrorText();
  const q = useAccessAudit(userId);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => void q.refetch()}>
      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t("tabs.audit")}</h2>
        {items.length === 0 ? <EmptyState>{t("auditEmpty")}</EmptyState> : null}
        <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t("auditList")}>
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-1.5 border-t border-(--line) pt-3 first:border-t-0 first:pt-0" data-testid="audit-item">
              <div className="text-sm">
                <strong>{auditLabel(i.action, t)}</strong>
                {i.target ? <> · {i.target.fullName}</> : null}
              </div>
              <div className="text-[13px] text-(--muted)">
                <time dateTime={i.createdAt}>{new Date(i.createdAt).toLocaleString(INTL_LOCALE[locale])}</time> · {i.actor ? i.actor.fullName : t("system")}
              </div>
              {i.changes.length > 0 ? <ChangeList changes={i.changes} /> : null}
            </li>
          ))}
        </ol>
        {q.isFetchNextPageError ? <p role="alert" className="m-0 text-sm text-[#8A1F1F]">{errorText.error(q.error, t("auditPageFailed"))}</p> : null}
        {q.hasNextPage ? (
          <SecondaryButton onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? t("loadingMore") : t("showMore")}
          </SecondaryButton>
        ) : null}
      </Card>
    </QueryState>
  );
}
