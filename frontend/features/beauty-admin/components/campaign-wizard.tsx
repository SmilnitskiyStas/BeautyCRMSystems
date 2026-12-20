"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canUseMarketing } from "@/features/beauty-auth/permissions";
import { useT } from "@/lib/i18n";
import { usePriceList } from "../hooks/use-beauty-admin";
import { useDeleteCampaign, useMarketingAvailability, usePromotions, useSaveCampaign, useSharedCoupons } from "../hooks/use-marketing";
import { isMarketingDisabled } from "../marketing/logic";
import { useMarketingErrorText } from "../use-i18n-helpers";
import { emptyForm, formFromDto, retemplate, toCampaignRequest, validateStep, type WizardForm } from "../marketing/wizard";
import type { CampaignDto } from "../types";
import { StepLaunch, StepReview } from "./campaign-wizard-review";
import { StepAudience, StepCoupon, StepPromo, StepText, type SampleInfo } from "./campaign-wizard-steps";
import { ErrorLine, MarketingDisabledNotice, MarketingForbiddenNotice } from "./marketing-notices";
import { ModalDialog } from "./modal-dialog";
import { Card, PageHeader, PrimaryButton, QueryState, SecondaryButton, TextLink } from "./ui";

const STEPS = ["promo", "audience", "text", "coupon", "review", "launch"] as const;

/**
 * Майстер розсилки (§26.12): акція -> аудиторія з переглядом -> текст -> купон -> перегляд -> запуск з обов'язковим підтвердженням.
 * Чернетка зберігається при переході до перегляду (кожне збереження збільшує `revision`).
 */
export function CampaignWizard({ campaign, presetPromotionId }: { campaign?: CampaignDto; presetPromotionId?: string }) {
  const { user } = useAuth();
  const allowed = canUseMarketing(user);
  const router = useRouter();
  const t = useT("campaigns");
  const legal = useT("legal");
  const errorText = useMarketingErrorText();
  const availability = useMarketingAvailability(allowed);
  const promos = usePromotions(allowed);
  const services = usePriceList();

  const [form, setForm] = useState<WizardForm>(() => (campaign ? formFromDto(campaign) : emptyForm()));
  const [step, setStep] = useState(1);
  const [campaignId, setCampaignId] = useState<string | null>(campaign?.id ?? null);
  const [revision, setRevision] = useState(campaign?.revision ?? 0);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const save = useSaveCampaign();
  const del = useDeleteCampaign();
  const [presetApplied, setPresetApplied] = useState(false);

  const promotions = useMemo(() => promos.data ?? [], [promos.data]);
  const promo = promotions.find((p) => p.id === form.promotionId);
  const sharedCoupons = useSharedCoupons(promo?.id, allowed && form.couponMode === "shared" && !!promo);
  const sharedCode = sharedCoupons.data?.find((c) => c.id === form.sharedCouponId)?.code;
  const serviceNames = useMemo(
    () => (promo ? promo.serviceIds.map((id) => services.data?.find((s) => s.serviceId === id)?.name).filter((n): n is string => !!n) : []),
    [promo, services.data],
  );
  const info: SampleInfo = { promo, serviceNames, sharedCode };

  // Попередньо вибрана акція (з «Ціни та акції» / ШІ): один раз, коли список акцій завантажено.
  // (коригування стану під час рендера: один раз, коли список акцій завантажено)
  if (!campaign && presetPromotionId && !presetApplied && promos.data) {
    setPresetApplied(true);
    const p = promos.data.find((x) => x.id === presetPromotionId);
    if (p) {
      const base = emptyForm();
      setForm(retemplate(base, { ...base, type: "promo", promotionId: p.id, name: t("wizard.defaultName", { name: p.name }), couponMode: p.access === "code_only" ? "personal" : "none" }));
    }
  }

  useEffect(() => heading.current?.focus(), [step]);

  if (!allowed) return <MarketingForbiddenNotice />;
  if (availability.disabled || isMarketingDisabled(promos.error)) {
    return (
      <>
        <TextLink href="/beauty/campaigns">{t("backToAll")}</TextLink>
        <MarketingDisabledNotice />
      </>
    );
  }

  const stepError = (n: number) => validateStep(n, form, promo, sharedCoupons.data, t);

  async function next() {
    setNotice(null);
    const err = stepError(step);
    if (err) {
      setProblem(err);
      return;
    }
    setProblem(null);
    if (step === 4) {
      try {
        const saved = await save.mutateAsync({ id: campaignId, request: toCampaignRequest(form) });
        setCampaignId(saved.id);
        setRevision(saved.revision);
      } catch (e) {
        setProblem(errorText.marketing(e, t("wizard.saveError")));
        return;
      }
    }
    setStep((s) => Math.min(6, s + 1));
  }

  const back = () => {
    setProblem(null);
    setStep((s) => Math.max(1, s - 1));
  };

  return (
    <>
      <TextLink href="/beauty/campaigns">{t("backToAll")}</TextLink>
      <PageHeader title={campaign ? t("wizard.editTitle") : t("wizard.newTitle")} subtitle={legal("campaign.wizardSubtitle")} />
      <nav aria-label={t("wizard.stepsAria")}>
        <ol className="m-0 flex list-none flex-wrap gap-2 p-0">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={step === i + 1 ? "step" : undefined}
              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${step === i + 1 ? "bg-(--accent) text-white" : step > i + 1 ? "bg-(--tint) text-(--ink)" : "bg-white text-(--muted)"}`}
            >
              {i + 1}. {t(`wizard.step.${s}`)}
            </li>
          ))}
        </ol>
      </nav>

      <Card className="flex flex-col gap-4">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
          {t("wizard.stepHeading", { step, total: STEPS.length, name: t(`wizard.step.${STEPS[step - 1]}`) })}
        </h2>
        {notice ? (
          <p role="status" data-testid="wizard-notice" className="m-0 rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">{notice}</p>
        ) : null}

        {step === 1 ? (
          <QueryState isPending={promos.isPending} isError={promos.isError} onRetry={() => promos.refetch()}>
            <StepPromo form={form} setForm={setForm} promotions={promotions} />
          </QueryState>
        ) : null}
        {step === 2 ? <StepAudience form={form} setForm={setForm} invalid={stepError(2)} /> : null}
        {step === 3 ? <StepText form={form} setForm={setForm} info={info} /> : null}
        {step === 4 ? <StepCoupon form={form} setForm={setForm} promo={promo} /> : null}
        {step === 5 ? <StepReview campaignId={campaignId} revision={revision} /> : null}
        {step === 6 && campaignId ? (
          <StepLaunch
            campaignId={campaignId}
            revision={revision}
            form={form}
            promo={promo}
            serviceNames={serviceNames}
            onDone={(c) => router.push(`/beauty/campaigns/${c.id}`)}
            onChanged={() => {
              setStep(5);
              setNotice(t("wizard.changed"));
            }}
          />
        ) : null}

        {problem ? <ErrorLine error={problem} /> : null}
        {save.isError && !problem ? <ErrorLine error={save.error} /> : null}

        <div className="flex flex-wrap gap-2 border-t border-(--line) pt-4">
          {step > 1 ? <SecondaryButton onClick={back}>{t("wizard.back")}</SecondaryButton> : null}
          {step < 6 ? (
            <PrimaryButton disabled={save.isPending} onClick={() => void next()}>
              {save.isPending ? t("wizard.saving") : step === 4 ? t("wizard.saveReview") : t("wizard.next")}
            </PrimaryButton>
          ) : null}
          {campaignId ? <SecondaryButton onClick={() => setAskDelete(true)}>{t("wizard.deleteDraft")}</SecondaryButton> : null}
        </div>
      </Card>

      {askDelete && campaignId ? (
        <ModalDialog
          title={t("wizard.deleteTitle")}
          busy={del.isPending}
          onClose={() => setAskDelete(false)}
          actions={
            <>
              <PrimaryButton
                disabled={del.isPending}
                onClick={() => del.mutate(campaignId, { onSuccess: () => router.push("/beauty/campaigns"), onError: () => setAskDelete(false) })}
              >
                {del.isPending ? t("wizard.deleting") : t("wizard.delete")}
              </PrimaryButton>
              <SecondaryButton disabled={del.isPending} onClick={() => setAskDelete(false)}>{t("cancel")}</SecondaryButton>
            </>
          }
        >
          <p className="m-0">{t("wizard.deleteText")}</p>
        </ModalDialog>
      ) : null}
    </>
  );
}
