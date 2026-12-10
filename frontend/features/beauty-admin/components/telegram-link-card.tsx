"use client";

import { useEffect, useId, useRef, useState } from "react";
import { accessOf } from "@/features/beauty-auth/access";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useLocale, useT } from "@/lib/i18n";
import { INTL_LOCALE, type Locale } from "@/lib/i18n/config";
import { useCreateTelegramLink, useDeleteTelegramLink, useTelegramLink } from "../hooks/use-telegram-link";
import {
  CONSENT_VERSION,
  TTL_MINUTES,
  canManageTelegramLink,
  cardView,
  channelsFromError,
  consentText,
  countdownLabel,
  currentVersionFromError,
  humanizeTelegramLinkError,
  revokeBanner,
  secondsLeft,
  stateAnnouncement,
  type TelegramChannelRef,
  type TelegramLinkState,
  type TelegramLinkStatus,
} from "../inventory/telegram-link";
import { ModalDialog } from "./modal-dialog";
import { Card, PrimaryButton, QueryState, SecondaryButton } from "./ui";

const timeLabel = (iso: string, locale: Locale) => new Date(iso).toLocaleTimeString(INTL_LOCALE[locale], { hour: "2-digit", minute: "2-digit" });
const dateLabel = (iso: string, locale: Locale) => new Date(iso).toLocaleDateString(INTL_LOCALE[locale], { day: "2-digit", month: "2-digit", year: "numeric" });
const dateTimeText = (iso: string, locale: Locale) => `${dateLabel(iso, locale)}, ${timeLabel(iso, locale)}`;

/** Видимий відлік TTL: окремий компонент, щоб секундні оновлення не перемальовували картку; не в live-області. */
function Countdown({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const t = useT("settings");
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = secondsLeft(expiresAt, now);
  useEffect(() => {
    if (left === 0 && !fired.current) {
      fired.current = true;
      onExpire();
    }
  }, [left, onExpire]);
  return (
    <p className="m-0 text-sm">
      {t("countdown.validUntil", { time: timeLabel(expiresAt, locale) })}
      {left > 0 ? <span className="text-(--muted)"> {t("countdown.left", { left: countdownLabel(left) })}</span> : <span> {t("countdown.expired")}</span>}
    </p>
  );
}

/** L1: коли підтверджено в боті + нагадування про відключення (посилання могли використати не ви). */
function ClaimNote({ claimedAt }: { claimedAt?: string | null }) {
  const t = useT("settings");
  const locale = useLocale();
  return (
    <>
      {claimedAt ? <p className="m-0 text-sm">{t("claim.confirmed", { date: dateTimeText(claimedAt, locale) })}</p> : null}
      <p className="m-0 text-[13px] text-(--muted)">{t("claim.notYou")}</p>
    </>
  );
}

function Body({ status, refetch }: { status: TelegramLinkStatus; refetch: () => void }) {
  const t = useT("settings");
  const tl = useT("legal");
  const tc = useT("common");
  const locale = useLocale();
  const errorText = useErrorText();
  const create = useCreateTelegramLink();
  const remove = useDeleteTelegramLink();
  const consentId = useId();
  const noteId = useId();
  const channelGroup = useId();
  const statusHeading = useRef<HTMLHeadingElement>(null);
  const prevState = useRef<TelegramLinkState | null>(null);

  // Токен/посилання - лише тут (стан компонента); не в URL, localStorage, логах, аналітиці.
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [channels, setChannels] = useState<TelegramChannelRef[]>([]);
  const [pickedChannel, setPickedChannel] = useState("");
  const [version, setVersion] = useState(status.consentVersion || CONSENT_VERSION);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [copied, setCopied] = useState("");
  const [confirming, setConfirming] = useState(false);

  // I4: у href лише справжній https://t.me/ (інакше посилання не показуємо).
  const safeLink = deepLink && /^https:\/\/t\.me\//.test(deepLink) ? deepLink : null;
  const view = cardView(status);
  const banner = revokeBanner(status, t);
  const busy = create.isPending || remove.isPending;

  // Зміна стану: одне озвучення (live) і фокус на заголовок статусу; перший рендер - без цього.
  useEffect(() => {
    const prev = prevState.current;
    prevState.current = status.state;
    if (prev === null || prev === status.state) return;
    setAnnounce(stateAnnouncement(status.state, prev, t) ?? "");
    statusHeading.current?.focus();
    if (status.state !== "pending") setDeepLink(null);
    if (status.state === "active") {
      setConsent(false);
      setError(null);
    }
  }, [status.state, t]);

  const botName = status.channel?.name ?? channels.find((c) => c.id === pickedChannel)?.name ?? null;
  const needsChannel = channels.length > 1;
  const canSubmit = consent && !busy && (!needsChannel || pickedChannel !== "");

  function connect(channelOverride?: string) {
    setError(null);
    setCopied("");
    create.mutate(
      { consent: true, consentVersion: version, ...(channelOverride || pickedChannel ? { channelId: channelOverride || pickedChannel } : {}) },
      {
        onSuccess: (r) => {
          setDeepLink(r.deepLink || null);
          setChannels([]);
          setPickedChannel("");
          create.reset();
        },
        onError: (e) => {
          const list = channelsFromError(e);
          if (list.length > 0) {
            setChannels(list);
            setPickedChannel("");
          }
          const v = currentVersionFromError(e);
          if (v) {
            setVersion(v);
            setConsent(false);
          }
          setError(humanizeTelegramLinkError(e, t, tl, errorText.error));
          create.reset();
        },
      },
    );
  }

  function disconnect() {
    setError(null);
    remove.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        setDeepLink(null);
      },
      onError: (e) => {
        setConfirming(false);
        setError(humanizeTelegramLinkError(e, t, tl, errorText.error));
      },
    });
  }

  async function copy() {
    if (!safeLink) return;
    try {
      await navigator.clipboard.writeText(safeLink);
      setCopied(t("link.copied"));
    } catch {
      setCopied(t("link.copyFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <h3
        ref={statusHeading}
        tabIndex={-1}
        className="m-0 text-base font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)"
      >
        {t("stateLabel", { state: t(`telegramState.${status.state}`) })}
      </h3>

      {banner ? (
        <p data-testid="tg-revoke-banner" className="m-0 rounded-xl bg-[#FFF3D6] px-3.5 py-2.5 text-sm text-[#5C4100]">
          {t("attention", { text: banner })}
        </p>
      ) : null}

      {view.disabledNote ? <p className="m-0 text-sm text-(--muted)">{t("disabledNote")}</p> : null}

      {status.state === "none" && !view.disabledNote ? (
        <div className="flex flex-col gap-3">
          <p id={consentId} className="m-0 text-sm">
            {consentText(botName, tl)}
          </p>
          {needsChannel ? (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 text-[13px] font-semibold">{t("pickBot")}</legend>
              {channels.map((c) => (
                <label key={c.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="radio" name={channelGroup} value={c.id} checked={pickedChannel === c.id} onChange={() => setPickedChannel(c.id)} className="h-5 w-5" />
                  {c.name}
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-describedby={consentId} className="mt-0.5 h-5 w-5 flex-none" />
            <span>{tl("telegram.agree")}</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton onClick={() => connect()} disabled={!canSubmit} aria-describedby={noteId}>
              {create.isPending ? t("link.creating") : t("connect")}
            </PrimaryButton>
            <p id={noteId} className="m-0 text-[13px] text-(--muted)">
              {!consent ? t("needConsent") : needsChannel && !pickedChannel ? t("pickBotFromList") : t("link.ttl", { minutes: TTL_MINUTES })}
            </p>
          </div>
        </div>
      ) : null}

      {status.state === "pending" ? (
        <div className="flex flex-col gap-3">
          {safeLink ? (
            <>
              <p className="m-0 text-sm">
                {status.channel ? t("link.instructionsNamed", { name: status.channel.name }) : t("link.instructions")}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <PrimaryButton href={safeLink} target="_blank" rel="noopener noreferrer">
                  {t("link.open")}
                </PrimaryButton>
                <SecondaryButton onClick={copy}>{t("link.copy")}</SecondaryButton>
              </div>
              <p role="status" className="m-0 text-[13px] text-(--muted)">
                {copied}
              </p>
            </>
          ) : (
            <p className="m-0 text-sm">{t("link.once")}</p>
          )}
          {status.expiresAt ? <Countdown expiresAt={status.expiresAt} onExpire={refetch} /> : null}
        </div>
      ) : null}

      {status.state === "awaitingConfirmation" ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm">{t("claim.received")}</p>
          <ClaimNote claimedAt={status.claimedAt} />
          {status.expiresAt ? <Countdown expiresAt={status.expiresAt} onExpire={refetch} /> : null}
        </div>
      ) : null}

      {status.state === "active" ? (
        <div className="flex flex-col gap-1 text-sm">
          <p className="m-0">
            {status.activatedAt
              ? status.channel
                ? t("connected.dateBot", { date: dateLabel(status.activatedAt, locale), name: status.channel.name })
                : t("connected.date", { date: dateLabel(status.activatedAt, locale) })
              : status.channel
                ? t("connected.bot", { name: status.channel.name })
                : t("connected.plain")}
          </p>
          <ClaimNote claimedAt={status.claimedAt} />
          <p className="m-0 text-(--muted)">{status.lastDeliveryAt ? t("delivery.last", { date: dateTimeText(status.lastDeliveryAt, locale) }) : t("delivery.none")}</p>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="m-0 rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          {error}
        </p>
      ) : null}

      {(status.state === "pending" || status.state === "awaitingConfirmation") && view.canRenew ? (
        <div>
          <SecondaryButton
            onClick={() => {
              // Згода вже дана при першому створенні; нове посилання замінює попереднє (replaced), канал той самий.
              connect(status.channel?.id);
            }}
            disabled={busy}
          >
            {t("link.renew")}
          </SecondaryButton>
        </div>
      ) : null}

      {view.canDisconnect ? (
        <div>
          <SecondaryButton onClick={() => setConfirming(true)} disabled={busy}>
            {t("disconnect.button")}
          </SecondaryButton>
        </div>
      ) : null}

      {confirming ? (
        <ModalDialog
          title={t("disconnect.title")}
          busy={remove.isPending}
          onClose={() => setConfirming(false)}
          actions={
            <>
              <PrimaryButton onClick={disconnect} disabled={remove.isPending}>
                {remove.isPending ? t("disconnect.running") : t("disconnect.button")}
              </PrimaryButton>
              <SecondaryButton onClick={() => setConfirming(false)} disabled={remove.isPending}>
                {tc("actions.cancel")}
              </SecondaryButton>
            </>
          }
        >
          <p className="m-0">{t("disconnect.info")}</p>
        </ModalDialog>
      ) : null}
    </div>
  );
}

/** Картка «Telegram-сповіщення складу» (§32.24.9): лише owner при увімкненому модулі `beauty_inventory`; сервер перевіряє незалежно. */
export function TelegramLinkCard() {
  const t = useT("settings");
  const allowed = canManageTelegramLink(accessOf(useAuth().user));
  const q = useTelegramLink(allowed);
  if (!allowed) return null;
  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">{t("cardTitle")}</h2>
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {q.data ? <Body status={q.data} refetch={() => void q.refetch()} /> : null}
      </QueryState>
    </Card>
  );
}
