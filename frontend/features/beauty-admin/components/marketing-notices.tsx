"use client";

import { useT } from "@/lib/i18n";
import { useMarketingErrorText } from "../use-i18n-helpers";
import { Card, SecondaryButton } from "./ui";

/** Функцію вимкнено (`marketing_disabled` / `module_disabled`, §26.11.1): пояснення замість екрана. */
export function MarketingDisabledNotice({ compact = false }: { compact?: boolean }) {
  const t = useT("campaigns");
  const legal = useT("legal");
  return (
    <Card as="div" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t("notice.disabledTitle")}</h2>
      <p data-testid="marketing-disabled" className="m-0 text-sm text-(--muted)">
        {compact ? t("notice.disabledShort") : legal("campaign.disabledText")}
      </p>
    </Card>
  );
}

/** Розділ недоступний ролі (specialist): без запитів і без даних. */
export function MarketingForbiddenNotice() {
  const t = useT("campaigns");
  return (
    <Card as="div">
      <p role="alert" className="m-0 text-sm">
        {t("notice.forbidden")}
      </p>
    </Card>
  );
}

export function ErrorLine({ error, fallback, onRetry }: { error: unknown; fallback?: string; onRetry?: () => void }) {
  const errorText = useMarketingErrorText();
  const common = useT("common");
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
      <span>{typeof error === "string" ? error : errorText.marketing(error, fallback)}</span>
      {onRetry ? <SecondaryButton onClick={onRetry}>{common("actions.retry")}</SecondaryButton> : null}
    </div>
  );
}
