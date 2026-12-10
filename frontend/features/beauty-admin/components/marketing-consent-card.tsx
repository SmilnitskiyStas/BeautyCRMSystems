"use client";

import { useId, useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { canManageConsent } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { useMarketingErrorText } from "../use-i18n-helpers";
import { useClientCoupons, useMarketingConsent, useSetMarketingConsent } from "../hooks/use-marketing";
import {
  BASIS_NOTE_MAX,
  consentEventLine,
  dmy,
  hintLabel,
  isMarketingDisabled,
} from "../marketing/logic";
import type { ConsentBasis, ConsentLevel } from "../types";
import { ErrorLine } from "./marketing-notices";
import { ModalDialog } from "./modal-dialog";
import { Badge, Card, FIELD_INPUT, FIELD_LABEL, PrimaryButton, SecondaryButton } from "./ui";

const TONE: Record<ConsentLevel, "ok" | "now" | "neutral"> = { full: "ok", selective: "now", none: "neutral" };
const RANK: Record<ConsentLevel, number> = { none: 0, selective: 1, full: 2 };
const BASES: ConsentBasis[] = ["written", "in_person", "other"];

/**
 * Маркетингова згода клієнта (§26.12): рівень, канал, джерело, версія тексту, журнал. Адмін може ЗНИЗИТИ або відкликати
 * (за підтвердженням); підвищення - лише з підставою й нотаткою і лише якщо `Marketing:AdminGrantEnabled` (інакше пояснення).
 */
export function MarketingConsentCard({ clientId }: { clientId: string }) {
  const { user } = useAuth();
  const t = useT("clients");
  const legal = useT("legal");
  const common = useT("common");
  const fmt = useFormat();
  const errorText = useMarketingErrorText();
  const allowed = canManageConsent(user);
  const q = useMarketingConsent(clientId, allowed);
  const set = useSetMarketingConsent(clientId);
  const [lower, setLower] = useState<ConsentLevel | null>(null);
  const [raising, setRaising] = useState(false);
  const [grantBlocked, setGrantBlocked] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (!allowed) return null;

  const data = q.data;
  const tg = data?.channels.find((c) => c.channel === "telegram");
  const level = tg?.level ?? "none";
  const grantOff = grantBlocked || data?.adminGrantEnabled === false;
  const canRaise = level !== "full";

  function lowerTo(target: ConsentLevel) {
    set.mutate(
      { channel: "telegram", level: target },
      {
        onSuccess: () => {
          setLower(null);
          setDone(target === "none" ? legal("consent.disabledDone") : legal("consent.loweredDone"));
        },
        onError: () => setLower(null),
      },
    );
  }

  return (
    <Card as="div" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{legal("consent.title")}</h2>
      {q.isPending ? <div role="status" className="text-sm text-(--muted)">{t("consent.loading")}</div> : null}
      {q.isError ? <ErrorLine error={q.error} fallback={t("consent.loadError")} onRetry={() => q.refetch()} /> : null}
      {data && tg ? (
        <>
          <div data-testid="consent-status" className="flex flex-col gap-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tg.state === "unset" ? "wait" : TONE[level]}>{tg.state === "unset" ? legal("consent.unset") : legal(`consent.level.${level}`)}</Badge>
              <span className="text-(--muted)">{t("consent.channel")}</span>
            </div>
            {tg.state === "set" ? (
              <>
                <span>
                  {tg.source ? legal(`consent.source.${tg.source}`) : ""}
                  {tg.source === "admin" && tg.updatedBy?.name ? `: ${tg.updatedBy.name}` : ""}
                  {tg.updatedAt ? `, ${fmt.dateTime(tg.updatedAt)}` : ""}
                </span>
                {tg.textVersion ? <span className="text-[13px] text-(--muted)">{legal("consent.textVersion", { version: tg.textVersion })}</span> : null}
              </>
            ) : (
              <span className="text-[13px] text-(--muted)">
                {legal("consent.neverGiven")} {data.offeredAt ? legal("consent.offeredAt", { date: fmt.dateTime(data.offeredAt) }) : legal("consent.notOffered")}
              </span>
            )}
            {!data.telegramAvailable ? <span className="text-[13px] text-(--muted)">{t("consent.noChat")}</span> : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {level === "full" ? <SecondaryButton onClick={() => setLower("selective")}>{t("consent.onlyPromos")}</SecondaryButton> : null}
            {level !== "none" ? <SecondaryButton onClick={() => setLower("none")}>{t("consent.disable")}</SecondaryButton> : null}
            {canRaise && !grantOff ? (
              <SecondaryButton aria-expanded={raising} onClick={() => setRaising((v) => !v)}>
                {legal("consent.raise")}
              </SecondaryButton>
            ) : null}
          </div>

          {canRaise && grantOff ? (
            <p data-testid="grant-unavailable" className="m-0 rounded-xl bg-(--page) p-3 text-[13px] text-(--muted)">
              {legal("consent.grantUnavailable")}
            </p>
          ) : null}

          {raising && canRaise && !grantOff ? (
            <RaiseForm
              current={level}
              busy={set.isPending}
              error={set.isError && !lower ? set.error : null}
              onSubmit={(input) =>
                set.mutate(
                  { channel: "telegram", ...input },
                  {
                    onSuccess: () => {
                      setRaising(false);
                      setDone(legal("consent.raisedDone"));
                    },
                    onError: (e) => {
                      if (e instanceof BeautyApiError && e.code === "admin_grant_disabled") {
                        setGrantBlocked(true);
                        setRaising(false);
                      }
                    },
                  },
                )
              }
            />
          ) : null}

          {done ? (
            <p role="status" className="m-0 rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">{done}</p>
          ) : null}
          {set.isError && !raising ? <ErrorLine error={set.error} /> : null}

          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{t("consent.history", { count: data.history.length })}</summary>
            {data.history.length === 0 ? (
              <p className="m-0 text-(--muted)">{t("consent.noHistory")}</p>
            ) : (
              <ol data-testid="consent-history" className="m-0 flex list-none flex-col gap-1.5 p-0">
                {data.history.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="border-t border-(--line) pt-1.5">
                    <span className="text-(--muted)">{fmt.dateTime(e.at)}: </span>
                    {consentEventLine(e, legal)}
                    {e.basisNote ? <span className="block text-[13px] text-(--muted)">{t("consent.noteLine", { note: e.basisNote })}</span> : null}
                  </li>
                ))}
              </ol>
            )}
          </details>
        </>
      ) : null}

      {lower ? (
        <ModalDialog
          title={lower === "none" ? legal("consent.disableTitle") : legal("consent.keepPromosTitle")}
          busy={set.isPending}
          onClose={() => setLower(null)}
          actions={
            <>
              <PrimaryButton disabled={set.isPending} onClick={() => lowerTo(lower)}>
                {set.isPending ? t("saving") : lower === "none" ? t("consent.disable") : t("consent.keepPromos")}
              </PrimaryButton>
              <SecondaryButton disabled={set.isPending} onClick={() => setLower(null)}>{common("actions.cancel")}</SecondaryButton>
            </>
          }
        >
          <p className="m-0">
            {lower === "none" ? legal("consent.disableText") : legal("consent.keepPromosText")}
          </p>
          {set.isError ? <p role="alert" className="m-0 text-[#8A1F1F]">{errorText.marketing(set.error)}</p> : null}
        </ModalDialog>
      ) : null}
    </Card>
  );
}

function RaiseForm({
  current,
  busy,
  error,
  onSubmit,
}: {
  current: ConsentLevel;
  busy: boolean;
  error: unknown;
  onSubmit: (v: { level: ConsentLevel; basis: ConsentBasis; basisNote: string }) => void;
}) {
  const t = useT("clients");
  const legal = useT("legal");
  const options = (["selective", "full"] as ConsentLevel[]).filter((l) => RANK[l] > RANK[current]);
  const [level, setLevel] = useState<ConsentLevel>(options[0]);
  const [basis, setBasis] = useState<ConsentBasis | "">("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!basis) return setProblem(legal("consent.basisRequired"));
    if (note.trim().length < 1) return setProblem(legal("consent.noteRequired"));
    if ([...note].length > BASIS_NOTE_MAX) return setProblem(t("consent.noteMax", { max: BASIS_NOTE_MAX }));
    setProblem(null);
    onSubmit({ level, basis, basisNote: note.trim() });
  }

  return (
    <form onSubmit={submit} aria-label={legal("consent.raiseForm")} className="flex flex-col gap-3 rounded-xl border border-dashed border-(--accent) p-3.5">
      <p className="m-0 rounded-xl bg-[#FFF1CC] px-3 py-2 text-[13px] text-[#5C3900]">
        {legal("consent.raiseWarning")}
      </p>
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className={`${FIELD_LABEL} mb-1 p-0`}>{legal("consent.newLevel")}</legend>
        {options.map((l) => (
          <label key={l} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input type="radio" name={`${id}-lvl`} checked={level === l} onChange={() => setLevel(l)} />
            {legal(`consent.level.${l}`)}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-b`} className={FIELD_LABEL}>{legal("consent.basisLabel")}</label>
        <select id={`${id}-b`} value={basis} onChange={(e) => setBasis(e.target.value as ConsentBasis | "")} className={FIELD_INPUT}>
          <option value="">{legal("consent.basisPick")}</option>
          {BASES.map((b) => (
            <option key={b} value={b}>{legal(`consent.basis.${b}`)}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-n`} className={FIELD_LABEL}>{legal("consent.noteLabel", { max: BASIS_NOTE_MAX })}</label>
        <textarea id={`${id}-n`} rows={2} maxLength={BASIS_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className="w-full resize-y rounded-xl border border-(--line-strong) px-3.5 py-2.5 text-[15px]" />
        <span className="text-xs text-(--muted)" aria-live="polite">{[...note].length} / {BASIS_NOTE_MAX}</span>
      </div>
      {problem ? <p role="alert" className="m-0 text-sm text-[#8A1F1F]">{problem}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
      <div>
        <PrimaryButton type="submit" disabled={busy}>{busy ? t("saving") : legal("consent.raiseSubmit")}</PrimaryButton>
      </div>
    </form>
  );
}

/** «Купони клієнта» (§26.12): лише `codeHint`, акція, строк, статус. Ховається, якщо розсилки вимкнено. */
export function ClientCouponsCard({ clientId }: { clientId: string }) {
  const { user } = useAuth();
  const t = useT("clients");
  const fmt = useFormat();
  const allowed = canManageConsent(user);
  const q = useClientCoupons(clientId, allowed);
  const [nowMs] = useState(() => Date.now());
  if (!allowed || (q.isError && isMarketingDisabled(q.error))) return null;
  const list = q.data ?? [];
  return (
    <Card as="div" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("coupons.title")}</h2>
      {q.isPending ? <div role="status" className="text-sm text-(--muted)">{t("consent.loading")}</div> : null}
      {q.isError ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : null}
      {q.isSuccess && list.length === 0 ? <p className="m-0 text-sm text-(--muted)">{t("coupons.empty")}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {list.map((c) => {
          const expired = Date.parse(c.validTo) <= nowMs;
          const state = c.status === "revoked" ? { label: t("coupons.revoked"), tone: "neutral" as const } : c.usedAt ? { label: t("coupons.used", { date: fmt.dateTime(c.usedAt) }), tone: "ok" as const } : expired ? { label: t("coupons.expired"), tone: "neutral" as const } : { label: t("coupons.validUntil", { date: dmy(c.validTo, undefined, true) }), tone: "now" as const };
          return (
            <li key={c.id} data-testid="client-coupon" className="flex flex-col gap-1 rounded-xl border border-(--line) p-3 text-sm">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{c.promotion.name}</span>
                <Badge tone={state.tone}>{state.label}</Badge>
              </span>
              <span className="text-(--muted)">
                {t("coupons.code")} <span aria-label={t("coupons.endsWith", { hint: c.codeHint })}>{hintLabel(c.codeHint)}</span>
                {c.campaign ? t("coupons.campaign", { name: c.campaign.name }) : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
