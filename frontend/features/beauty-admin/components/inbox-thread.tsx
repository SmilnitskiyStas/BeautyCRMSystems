"use client";

import { Fragment, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useT } from "@/lib/i18n";
import { maskCouponCodes } from "../marketing/logic";
import { safeMask } from "../phone";
import {
  aiStateView,
  buttonLabels,
  channelLabel,
  clockOf,
  contactChip,
  dayHeading,
  failureLabel,
  handoffReasonLabel,
  hasControlChars,
  marketingChip,
  maskLabel,
  measureReply,
  pressedText,
  replyBlockedText,
  replyWindowHint,
  senderOf,
} from "../inbox-logic";
import { useAiChannel, useConversation, useMarkConversationRead, useReplyToConversation, useResolveConversation, useResumeAi } from "../hooks/use-inbox";
import { useLocations } from "../hooks/use-beauty-admin";
import { reminderLine } from "../reminders";
import type { ConversationDetail, ConversationMessage, ConversationSummary } from "../types";
import { AiActionsMenu } from "./ai-actions-menu";
import { AiConfirmDialog } from "./ai-confirm-dialog";
import { ConfirmedBadge } from "./client-confirmed-badge";
import { Badge, Card, FIELD_LABEL, PrimaryButton, QueryState, TextLink } from "./ui";

const subscribeVisibility = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};
const isVisible = () => document.visibilityState !== "hidden";

/** §36.7: значок каналу в списку й заголовку; власну назву каналу показуємо, якщо вона відрізняється від типу. */
export function ChannelTag({ channel }: { channel: ConversationSummary["channel"] }) {
  const t = useT("inbox");
  const label = channelLabel(channel.type, t);
  return (
    <>
      <span data-testid="channel-tag" className="rounded-md border border-(--line-strong) px-1.5 py-0.5 text-xs font-semibold text-(--ink)">
        <span className="sr-only">{t("channel.tag")}</span>
        {label}
      </span>
      {channel.name && channel.name !== label ? <span>{channel.name}</span> : null}
    </>
  );
}

/** Поточний час із кроком 30 с: підказка про вікно відповіді оновлюється навіть без нових даних. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Бульбашка повідомлення: напрямок, відправник, час у зоні закладу, статус доставки / очікування. */
function Bubble({ m, timezone }: { m: ConversationMessage; timezone?: string }) {
  const inbound = m.direction === "inbound";
  const system = m.senderType === "system";
  const t = useT("inbox");
  const mk = marketingChip(m, t);
  const pressed = mk ? null : pressedText(m, t);
  const chip = contactChip(m, t) ?? mk;
  const labels = buttonLabels(m);
  const tone = system
    ? "bg-white text-(--muted)"
    : inbound
      ? "border border-(--line-strong) bg-white"
      : m.senderType === "staff"
        ? "bg-(--accent) text-white"
        : "bg-(--tint)";
  return (
    <li data-testid="message" data-status={m.status} data-kind={pressed ? "callback" : chip ? "contact" : undefined} className={`flex flex-col gap-1 ${inbound ? "items-start" : system ? "items-center" : "items-end"}`}>
      <div
        className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-snug break-words whitespace-pre-wrap sm:max-w-[80%] ${tone} ${m.status === "draft" ? "border border-dashed border-(--accent)" : ""}`}
      >
        {chip ?? pressed ?? maskCouponCodes(m.body)}
      </div>
      {labels.length > 0 ? (
        <ul
          data-testid="client-buttons"
          aria-label={t("bubble.buttonsLabel")}
          className="m-0 flex max-w-[92%] list-none flex-wrap gap-1.5 p-0 sm:max-w-[80%]"
        >
          {labels.map((label, i) => (
            <li
              key={`${i}-${label}`}
              data-testid="client-button"
              className="cursor-default rounded-full border border-dashed border-(--line-strong) bg-white px-3 py-1 text-xs text-(--muted) select-none"
            >
              {label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--muted)">
        <span className="font-semibold">{senderOf(m, t)}</span>
        <time dateTime={m.createdAt}>{clockOf(m.createdAt, timezone)}</time>
        {m.status === "held" ? (
          <Badge tone="wait" className="!px-2 !py-0.5 !text-xs">
            {t("bubble.held")}
          </Badge>
        ) : null}
        {m.status === "draft" ? (
          <Badge tone="neutral" className="!px-2 !py-0.5 !text-xs">
            {t("bubble.draft")}
          </Badge>
        ) : null}
        {m.status === "sending" || m.status === "pending" ? <span>{t("bubble.sending")}</span> : null}
        {m.status === "failed" ? <span className="font-semibold text-[#8A1F1F]">{failureLabel(m.failureCode, t)}</span> : null}
      </div>
    </li>
  );
}

function ReplyBox({ id, conv }: { id: string; conv: ConversationDetail["conversation"] }) {
  const { canReply, replyBlockedReason: blockedReason, textLimit } = conv;
  const t = useT("inbox");
  const errors = useErrorText();
  const windowHint = replyWindowHint(conv.replyWindowEndsAt, useNow(), t);
  const reply = useReplyToConversation(id);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  /** Ключ ідемпотентності на спробу: повтор того самого тексту після збою мережі використовує той самий ключ. */
  const attempt = useRef<{ text: string; key: string } | null>(null);
  const areaId = useId();
  const counterId = useId();
  const hintId = useId();
  const controlId = useId();
  const { used: len, max, bytes, tooLong } = measureReply(text, textLimit);
  const control = hasControlChars(text);
  const invalid = len === 0 || tooLong || control;
  const blockedBox = useRef<HTMLDivElement>(null);
  /** Форма зникла разом із фокусом (вікно закрилось, канал вимкнули): переносимо фокус на пояснення. */
  const refocus = useRef(false);
  const formRef = useCallback((node: HTMLFormElement) => () => {
    if (node.contains(document.activeElement)) refocus.current = true;
  }, []);
  useEffect(() => {
    if (!canReply && refocus.current) blockedBox.current?.focus();
    refocus.current = false;
  }, [canReply]);

  function send() {
    const body = text.trim();
    if (invalid || reply.isPending || !canReply) return;
    if (attempt.current?.text !== body) attempt.current = { text: body, key: crypto.randomUUID() };
    setError(null);
    reply.mutate(
      { text: body, key: attempt.current.key },
      {
        onSuccess: () => {
          attempt.current = null;
          setText("");
          area.current?.focus();
        },
        onError: (e) => {
          // Постійні відмови не повторюємо тим самим ключем; мережа / 429 / 5xx - повтор безпечний (ідемпотентно).
          if (e instanceof BeautyApiError && ["idempotency_conflict", "invalid_text", "invalid_length", "channel_inactive", "channel_unsupported", "reply_window_closed"].includes(e.code)) {
            attempt.current = null;
            // Кнопка «Надіслати» на час запиту вимкнена, тож фокус із форми вже міг перейти на body.
            if (document.activeElement === document.body) refocus.current = true;
          }
          const message = errors.error(e, t("reply.failed"));
          const seconds = e instanceof BeautyApiError && e.status === 429 ? e.retryAfterSeconds : undefined;
          setError(seconds ? t("reply.retryIn", { error: message, seconds }) : message);
        },
      },
    );
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div>
      <div role="status" ref={blockedBox} tabIndex={-1}>
        {canReply ? null : (
          <p
            data-testid="reply-blocked"
            className={`rounded-xl px-3.5 py-3 text-sm ${blockedReason === "reply_window_closed" ? "bg-[#FFF1CC] text-[#5C3900]" : "bg-(--page)"}`}
          >
            {replyBlockedText(blockedReason, t)}
          </p>
        )}
      </div>
      {canReply ? (
        <form
          ref={formRef}
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label htmlFor={areaId} className={FIELD_LABEL}>
            {t("reply.label", { channel: channelLabel(conv.channel.type, t) })}
          </label>
          {windowHint ? (
            <p id={hintId} data-testid="reply-window" className="m-0 text-[13px] font-semibold text-[#5C3900]">
              {t("window.label", { hint: windowHint })}
            </p>
          ) : null}
          <textarea
            ref={area}
            id={areaId}
            value={text}
            rows={3}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            aria-describedby={[windowHint ? hintId : "", counterId, control ? controlId : ""].filter(Boolean).join(" ")}
            aria-invalid={tooLong || control || undefined}
            placeholder={t("reply.placeholder")}
            className="min-h-24 w-full rounded-xl border border-(--line-strong) bg-white px-3.5 py-2.5 text-[15px] text-(--ink) aria-[invalid=true]:border-[#8A1F1F]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span id={counterId} className={`text-[13px] ${tooLong ? "font-semibold text-[#8A1F1F]" : "text-(--muted)"}`}>
              {t(tooLong ? (bytes ? "reply.counterBytesLong" : "reply.counterLong") : bytes ? "reply.counterBytes" : "reply.counter", { used: String(len), max: String(max) })}
            </span>
            <PrimaryButton type="submit" disabled={invalid || reply.isPending}>
              {reply.isPending ? t("reply.sendingBtn") : t("reply.send")}
            </PrimaryButton>
          </div>
          <span role="status" data-testid="reply-limit-status" className="sr-only">
            {tooLong ? t("reply.overLimit") : ""}
          </span>
          {control ? (
            <p id={controlId} className="m-0 text-[13px] font-semibold text-[#8A1F1F]">
              {t("reply.control")}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

export function ConversationThread({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT("inbox");
  const tCal = useT("calendar");
  const f = useFormat();
  const errors = useErrorText();
  const q = useConversation(id);
  const locations = useLocations();
  const aiChannel = useAiChannel();
  const resume = useResumeAi(id);
  const resolve = useResolveConversation(id);
  const markRead = useMarkConversationRead(id);
  const visible = useSyncExternalStore(subscribeVisibility, isVisible, () => true);
  const [confirming, setConfirming] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [resolved, setResolved] = useState(false);
  /** Роздільник «нові повідомлення» визначається один раз при першому завантаженні розмови. */
  const [divider, setDivider] = useState<{ ready: boolean; id: string | null }>({ ready: false, id: null });
  const heading = useRef<HTMLHeadingElement>(null);
  const log = useRef<HTMLUListElement>(null);
  const resumeBtn = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const markedFor = useRef<string | null>(null);

  const data = q.data;
  const conv = data?.conversation;
  const timezone = locations.data?.find((l) => l.id === conv?.location?.id)?.timezone;
  const messages = data?.messages ?? [];
  const lastInbound = [...messages].reverse().find((m) => m.direction === "inbound");
  const lastInboundId = lastInbound?.id;
  const unread = conv?.unreadCount ?? 0;
  const markReadMutate = markRead.mutate;
  if (data && !divider.ready) {
    const inbound = data.messages.filter((m) => m.direction === "inbound");
    setDivider({ ready: true, id: unread > 0 ? (inbound[Math.max(0, inbound.length - unread)]?.id ?? null) : null });
  }
  const dividerId = divider.id;
  const rows = messages.map((m, i) => {
    const day = dayHeading(m.createdAt, timezone, undefined, t, f);
    return { m, day, head: i === 0 || day !== dayHeading(messages[i - 1].createdAt, timezone, undefined, t, f) };
  });

  // Фокус на заголовок розмови при відкритті (клавіатура / скрінрідер).
  const hasConv = !!conv;
  useEffect(() => {
    if (hasConv) heading.current?.focus();
  }, [id, hasConv]);

  // Повернення фокуса після закриття діалогу «Повернути ШІ».
  useEffect(() => {
    if (wasConfirming.current && !confirming) (resumeBtn.current ?? heading.current)?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  // «Прочитано»: при відкритті й коли вкладка знову видима; не частіше одного разу на останнє вхідне.
  useEffect(() => {
    if (!visible || unread <= 0 || !lastInboundId || markedFor.current === lastInboundId) return;
    markedFor.current = lastInboundId;
    markReadMutate(lastInboundId);
  }, [visible, unread, lastInboundId, markReadMutate]);

  // Нові повідомлення: прокрутка донизу.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const ai = !!conv && aiChannel(conv.channel.type);
  const state = conv ? aiStateView(conv, timezone, undefined, ai, t, f) : null;
  const canResume = ai && (conv?.aiState === "handoff" || !!conv?.awaitingStaffSince);
  /** Розмова в стані очікування (needsReply / held / handoff): її можна закрити без відповіді. */
  const canResolve = canResume || !!conv?.awaitingStaffSince || messages.some((m) => m.status === "held");
  function markResolved() {
    setResumed(false);
    resolve.mutate(undefined, {
      onSuccess: () => {
        setResolved(true);
        heading.current?.focus();
      },
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {conv ? (
          <>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onBack}
                className="min-h-11 cursor-pointer self-start border-0 bg-transparent p-0 text-sm font-semibold text-(--accent) underline lg:hidden"
              >
                {t("thread.back")}
              </button>
              <h2 ref={heading} tabIndex={-1} className="beauty-display text-xl font-semibold outline-none">
                {conv.title}
              </h2>
              <p className="flex flex-wrap items-center gap-x-1 text-sm text-(--muted)">
                <ChannelTag channel={conv.channel} />
                {conv.location ? <span>· {conv.location.name}</span> : null}
              </p>
              {safeMask(conv.client?.phoneMasked) ? (
                <p data-testid="phone-masked" aria-label={maskLabel(safeMask(conv.client?.phoneMasked)!, t)} className="m-0 text-sm text-(--muted)">
                  {t("phone.label")}<span aria-hidden="true">{safeMask(conv.client?.phoneMasked)}</span>
                </p>
              ) : null}
              {conv.client?.phonePending ? (
                <div data-testid="phone-pending-badge" className="flex flex-wrap items-center gap-2">
                  <Badge tone="wait">{t("phone.pending")}</Badge>
                  <TextLink href={`/beauty/clients/${conv.client.id}`}>{t("phone.resolve")}</TextLink>
                </div>
              ) : null}
              {conv.client ? <TextLink href={`/beauty/clients/${conv.client.id}`}>{t("thread.profile")}</TextLink> : null}
            </div>

            {state ? (
              <div data-testid="ai-state" className="flex flex-col gap-3 rounded-xl bg-(--page) p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <Badge tone={state.tone} className="max-w-full !whitespace-normal">
                    {state.label}
                  </Badge>
                  {state.extra ? <span className="text-xs text-(--muted)">{state.extra}</span> : null}
                </div>
                {canResolve && !confirming ? (
                  <AiActionsMenu
                    buttonRef={resumeBtn}
                    busy={resolve.isPending}
                    actions={[
                      ...(ai ? [{
                        key: "resume",
                        label: t("actions.resume"),
                        hint: canResume ? t("actions.resumeHint") : t("actions.resumeDisabled"),
                        disabled: !canResume,
                        onSelect: () => {
                          setResumed(false);
                          setResolved(false);
                          setConfirming(true);
                        },
                      }] : []),
                      {
                        key: "resolve",
                        label: t("actions.resolve"),
                        hint: ai ? t("actions.resolveHintAi") : t("actions.resolveHint"),
                        onSelect: markResolved,
                      },
                    ]}
                  />
                ) : null}
              </div>
            ) : null}
            {confirming ? (
              <AiConfirmDialog
                title={t("resume.title")}
                confirmLabel={t("actions.resume")}
                busy={resume.isPending}
                onCancel={() => setConfirming(false)}
                onConfirm={() =>
                  resume.mutate(undefined, {
                    onSuccess: () => {
                      setConfirming(false);
                      setResumed(true);
                    },
                  })
                }
              >
                <p>{t("resume.text")}</p>
                {conv.handoffReason ? <p>{t("resume.reason", { reason: handoffReasonLabel(conv.handoffReason, t) })}</p> : null}
                {resume.isError ? (
                  <p role="alert" className="font-semibold">
                    {errors.error(resume.error, t("resume.error"))}
                  </p>
                ) : null}
              </AiConfirmDialog>
            ) : null}
            <div role="status" data-testid="resolve-status">
              {resolved ? <p className="rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">{t("resolvedDone")}</p> : null}
            </div>
            {resolve.isError ? (
              <p role="alert" data-testid="resolve-error" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
                {errors.resolve(resolve.error)}
              </p>
            ) : null}
            {resumed ? (
              <p role="status" className="rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">
                {t("resume.done")}
              </p>
            ) : null}

            {data && data.upcomingAppointments.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <h3 className="text-sm font-semibold">{t("thread.upcoming")}</h3>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                  {data.upcomingAppointments.map((a) => (
                    <li key={a.id} className="rounded-xl border border-(--line) px-3 py-2">
                      <span className="font-semibold">
                        {f.dateTime(a.startsAt, locations.data?.find((l) => l.name === a.locationName)?.timezone ?? timezone)}
                      </span>
                      {` · ${a.serviceName} · ${a.locationName}`}
                      <div className="text-(--muted)">{t("thread.reminder", { line: reminderLine(a.reminders.method, a.reminders.offsetsMinutes, tCal) })}</div>
                      {a.clientConfirmedAt ? (
                        <div className="mt-1">
                          <ConfirmedBadge at={a.clientConfirmedAt} timezone={locations.data?.find((l) => l.name === a.locationName)?.timezone ?? timezone} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {messages.length === 0 ? (
              <p className="text-sm text-(--muted)">{t("thread.noMessages")}</p>
            ) : (
              <ul
                ref={log}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                aria-label={t("thread.messagesLabel")}
                tabIndex={0}
                className="m-0 flex max-h-[50vh] min-h-40 list-none flex-col gap-3 overflow-y-auto rounded-xl bg-(--page) p-3"
              >
                {rows.map(({ m, day, head }) => {
                  return (
                    <Fragment key={m.id}>
                      {head ? <li className="self-center text-xs font-semibold text-(--muted)">{day}</li> : null}
                      {m.id === dividerId ? (
                        <li data-testid="unread-divider" className="flex items-center gap-2 text-xs font-semibold text-(--accent)">
                          <span aria-hidden="true" className="h-px flex-1 bg-(--accent)" />
                          {t("thread.newMessages")}
                          <span aria-hidden="true" className="h-px flex-1 bg-(--accent)" />
                        </li>
                      ) : null}
                      <Bubble m={m} timezone={timezone} />
                    </Fragment>
                  );
                })}
              </ul>
            )}

            <ReplyBox id={id} conv={conv} />
          </>
        ) : null}
      </QueryState>
    </Card>
  );
}
