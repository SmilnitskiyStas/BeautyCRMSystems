"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { canSeeFullPhone } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { useResolvePhonePending } from "../hooks/use-finance";
import { telHref } from "../phone";
import type { ClientPhoneInfo, PhonePendingAction } from "../types";
import { AiConfirmDialog } from "./ai-confirm-dialog";
import { Badge, Card, SecondaryButton, TextLink, PrimaryButton } from "./ui";

/**
 * Телефон у картці клієнта (§25.8): наявність, джерело, згода на дзвінок, інший номер із чату (pending) з діями
 * «Замінити» / «Залишити поточний» (обидві за підтвердженням) і позначка «можливий дубль». Повний номер бачать лише owner/admin.
 */
export function ClientPhoneCard({ clientId, info }: { clientId: string; info: ClientPhoneInfo }) {
  const { user } = useAuth();
  const t = useT("clients");
  const legal = useT("legal");
  const fmt = useFormat();
  const errorText = useErrorText();
  const resolve = useResolvePhonePending(clientId);
  const [confirming, setConfirming] = useState<PhonePendingAction | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canSeeFullPhone(user)) return null;

  const pending = info.phonePending;
  function run(action: PhonePendingAction) {
    setError(null);
    resolve.mutate(action, {
      onSuccess: () => {
        setConfirming(null);
        setResult(action === "accept" ? t("phone.replaced") : t("phone.kept"));
      },
      onError: (e) => {
        setConfirming(null);
        setError(errorText.error(e, t("phone.error")));
      },
    });
  }

  return (
    <Card as="div" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("phone.title")}</h2>
      <div data-testid="phone-status" className="flex flex-col gap-1.5 text-sm">
        {info.phone ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <a href={telHref(info.phone)} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-(--accent) underline">
                {info.phone}
              </a>
              {info.phoneSource ? <Badge tone="neutral">{t(`phone.source.${info.phoneSource}`)}</Badge> : null}
            </div>
            <span className="text-[13px] text-(--muted)">
              {info.callConsentAt ? legal("callConsent.at", { date: fmt.dateTime(info.callConsentAt) }) : legal("callConsent.none")}
            </span>
          </>
        ) : (
          <>
            <strong>{t("phone.none")}</strong>
            <span className="text-[13px] text-(--muted)">{t("phone.noneHint")}</span>
          </>
        )}
      </div>

      {info.possibleDuplicate ? (
        <p data-testid="possible-duplicate" className="m-0 rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">
          {t("phone.duplicate")} <TextLink href={`/beauty/clients/${info.possibleDuplicate.id}`}>{info.possibleDuplicate.name} →</TextLink>
        </p>
      ) : null}

      {pending ? (
        <div role="group" aria-label={t("phone.pendingGroup")} data-testid="phone-pending" className="flex flex-col gap-2 rounded-xl border border-dashed border-(--accent) p-3.5 text-sm">
          <p className="m-0">
            {t("phone.pendingText")} <a href={telHref(pending.phone)} className="font-semibold text-(--accent) underline">{pending.phone}</a>
            {pending.at ? ` (${fmt.dateTime(pending.at)})` : ""}
          </p>
          <p className="m-0 text-[13px] text-(--muted)">{t("phone.pendingHint")}</p>
          {confirming ? (
            <AiConfirmDialog
              title={confirming === "accept" ? t("phone.replaceTitle") : t("phone.keepTitle")}
              confirmLabel={confirming === "accept" ? t("phone.replace") : t("phone.keep")}
              busy={resolve.isPending}
              onCancel={() => setConfirming(null)}
              onConfirm={() => run(confirming)}
            >
              {confirming === "accept" ? (
                <p>{t("phone.replaceText", { from: info.phone ?? "—", to: pending.phone })}</p>
              ) : (
                <p>{t("phone.keepText", { phone: pending.phone })}</p>
              )}
            </AiConfirmDialog>
          ) : (
            <div className="flex flex-wrap gap-2">
              <PrimaryButton onClick={() => setConfirming("accept")}>{t("phone.replace")}</PrimaryButton>
              <SecondaryButton onClick={() => setConfirming("reject")}>{t("phone.keep")}</SecondaryButton>
            </div>
          )}
        </div>
      ) : null}

      {result ? (
        <p role="status" className="m-0 rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">
          {result}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          {error}
        </p>
      ) : null}
    </Card>
  );
}
