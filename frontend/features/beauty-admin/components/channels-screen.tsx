"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  useChannels,
  useConnectChannel,
  useDisconnectChannel,
  useSyncTelegramCommands,
  useUpdateChannel,
} from "../hooks/use-beauty-admin";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useT } from "@/lib/i18n";
import { stamp, supportsAi } from "../inbox-logic";
import type { ChannelConfig, ChannelId, ChannelPatch } from "../types";
import { buildChannelPreview } from "./channel-preview";
import {
  Badge,
  Card,
  FIELD_INPUT,
  FIELD_LABEL,
  PageHeader,
  PrimaryButton,
  QueryState,
  SecondaryButton,
  Switch,
} from "./ui";

const MODES = ["suggest", "confirm", "auto"] as const;

/** Без `capabilities` (старий backend) - за таблицею §36.1: підключаються лише Telegram та Instagram. */
const isConnectable = (c: ChannelConfig) => c.capabilities?.connectable ?? (c.id === "tg" || c.id === "ig");
/** §36.3: канал спільного webhook без привʼязаного акаунта не отримає повідомлень (ADR-029: перепідключити). */
const needsRebind = (c: ChannelConfig) => c.connected && c.capabilities?.routing === "meta_shared" && c.capabilities.connectable && !c.externalAccountId;

const TYPE_BY_ID: Record<ChannelId, string> = { tg: "telegram", ig: "instagram", fb: "facebook", wa: "whatsapp", vb: "viber", web: "widget" };
const hasAi = (c: ChannelConfig) => supportsAi(TYPE_BY_ID[c.id], c.capabilities);

/** Назва каналу: бренди як є, власний віджет - мовою адмінки. */
function useChannelName() {
  const t = useT("channels");
  return (c: ChannelConfig) => (c.id === "web" ? t("meta.web.name") : c.name);
}

function AccountStatus({ channel }: { channel: ChannelConfig }) {
  const t = useT("channels");
  const f = useFormat();
  const at = (iso: string) => stamp(iso, undefined, undefined, f);
  const account = channel.externalAccountLabel ?? channel.externalAccountId;
  const rows: [string, string][] = [];
  if (account) rows.push([t("account.linked"), account]);
  if (channel.externalAccountVerifiedAt) rows.push([t("account.verified"), at(channel.externalAccountVerifiedAt)]);
  if (channel.lastInboundAt) rows.push([t("account.lastInbound"), at(channel.lastInboundAt)]);
  return (
    <>
      {rows.length > 0 ? (
        <dl data-testid="channel-account" className="m-0 flex flex-col gap-1.5 text-sm">
          {rows.map(([term, value]) => (
            <div key={term} className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-(--muted)">{term}</dt>
              <dd className="m-0 font-semibold break-all">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {channel.lastError ? (
        <div role="note" data-testid="channel-error" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          <strong>{channel.lastErrorAt ? t("account.errorTitleAt", { time: at(channel.lastErrorAt) }) : t("account.errorTitle")}</strong>
          {t.has(`lastError.${channel.lastError}`) ? t(`lastError.${channel.lastError}` as "lastError.token_invalid") : t("lastError.unknown", { code: channel.lastError })}
        </div>
      ) : null}
      {needsRebind(channel) ? (
        <p role="note" className="rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">
          {t("account.rebind")}
        </p>
      ) : null}
    </>
  );
}

function ConnectForm({ channel, onDone }: { channel: ChannelConfig; onDone: (message: string) => void }) {
  const t = useT("channels");
  const errors = useErrorText();
  const name = useChannelName();
  const [secret, setSecret] = useState("");
  const connect = useConnectChannel(() => onDone(channel.connected ? t("connect.updated") : t("connect.done")));
  const inputId = useId();
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        connect.mutate({ id: channel.id, secret }, { onSuccess: () => setSecret("") });
      }}
    >
      <div className="text-[15px] font-semibold">{channel.connected ? t("connect.updateTitle") : t("connect.howTitle")}</div>
      <div className="rounded-xl bg-(--page) px-3.5 py-3 text-sm leading-normal">{t(`meta.${channel.id}.how`)}</div>
      <label htmlFor={inputId} className={FIELD_LABEL}>
        {t(`meta.${channel.id}.field`)}
      </label>
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder={t(`meta.${channel.id}.placeholder`)}
        className={FIELD_INPUT}
      />
      <div className="text-[13px] text-(--muted)">
        {t("connect.keysNote")}
      </div>
      {connect.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {errors.channel(connect.error, t("connect.failed"))}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={connect.isPending}>
        {connect.isPending ? t("connect.busy") : channel.connected ? t("connect.saveToken") : t("connect.submit", { name: name(channel) })}
      </PrimaryButton>
    </form>
  );
}

/** §23.10: кнопки в Telegram-чаті й оновлення меню команд бота. Токен бота в UI не показується й не передається. */
function TelegramButtons({ channel, patch }: { channel: ChannelConfig; patch: (p: ChannelPatch) => void }) {
  const t = useT("channels");
  const errors = useErrorText();
  const sync = useSyncTelegramCommands();
  const assistantNoteId = useId();
  const noteId = useId();
  const flowNoteId = useId();
  const assistantOn = channel.assistantEnabled === true;
  const buttonsOn = assistantOn && channel.buttons !== false;
  const flowOn = buttonsOn && channel.bookingFlow !== false;
  const assistantLabel = t("telegram.assistant");
  const label = t("telegram.buttons");
  const flowLabel = t("telegram.flow");
  return (
    <div data-testid="telegram-buttons" className="flex flex-col gap-2.5 border-t border-(--line) pt-3.5">
      <div className="flex items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{assistantLabel}</span>
          <span id={assistantNoteId} className="text-[13px] leading-snug text-(--muted)">
            {t("telegram.assistantNote")}
          </span>
        </span>
        <span aria-describedby={assistantNoteId}>
          <Switch label={assistantLabel} checked={assistantOn} onChange={(v) => patch({ assistantEnabled: v })} />
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{label}</span>
          <span id={noteId} className="text-[13px] leading-snug text-(--muted)">
            {assistantOn
              ? t("telegram.buttonsNote")
              : t("telegram.buttonsOff")}
          </span>
        </span>
        <span aria-describedby={noteId}>
          <Switch label={label} checked={buttonsOn} disabled={!assistantOn} onChange={(v) => patch({ buttons: v })} />
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{flowLabel}</span>
          <span id={flowNoteId} className="text-[13px] leading-snug text-(--muted)">
            {buttonsOn
              ? t("telegram.flowNote")
              : t("telegram.flowOff")}
          </span>
        </span>
        <span aria-describedby={flowNoteId}>
          <Switch label={flowLabel} checked={flowOn} disabled={!buttonsOn} onChange={(v) => patch({ bookingFlow: v })} />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SecondaryButton disabled={sync.isPending || !channel.connected} onClick={() => sync.mutate(channel.id)}>
          {sync.isPending ? t("telegram.syncBusy") : t("telegram.sync")}
        </SecondaryButton>
        <span className="min-w-[200px] flex-1 text-[13px] text-(--muted)">
          {t("telegram.syncNote")}
        </span>
      </div>
      {sync.isSuccess ? (
        <p role="status" className="rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">
          {t("telegram.syncDone")}
        </p>
      ) : null}
      {sync.isError ? (
        <p role="alert" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          {errors.syncCommands(sync.error)}
        </p>
      ) : null}
    </div>
  );
}

function ChannelSettings({ channel, onDone }: { channel: ChannelConfig; onDone: (message: string) => void }) {
  const t = useT("channels");
  const errors = useErrorText();
  const update = useUpdateChannel();
  const disconnect = useDisconnectChannel(() => onDone(t("settings.disconnected")));
  const [confirmOff, setConfirmOff] = useState(false);
  const offButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const warningId = useId();
  // Фокус: у підтвердженні на безпечну дію, після «Залишити» назад на «Відключити канал».
  useEffect(() => {
    if (confirmOff) keepButton.current?.focus();
    else if (wasConfirming.current) offButton.current?.focus();
    wasConfirming.current = confirmOff;
  }, [confirmOff]);
  const [greeting, setGreeting] = useState<string | null>(null);
  const modeId = useId();
  const greetingId = useId();
  const patch = (p: ChannelPatch) => update.mutate({ id: channel.id, patch: p });
  const ai = hasAi(channel);
  const aiActive = ai && channel.connected && channel.ai;
  const mode = MODES.find((m) => m === channel.mode) ?? MODES[0];

  const toggles: { label: string; note: string; checked: boolean; onChange: (v: boolean) => void }[] = [
    { label: t("settings.inbox"), note: ai ? t("settings.inboxNoteAi") : t("settings.inboxNote"), checked: channel.inbox, onChange: (v) => patch({ inbox: v }) },
    { label: t("settings.booking"), note: t("settings.bookingNote"), checked: channel.booking, onChange: (v) => patch({ booking: v }) },
    { label: t("settings.ai"), note: t("settings.aiNote"), checked: channel.ai, onChange: (v) => patch({ ai: v }) },
  ];

  return (
    <>
      {update.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {t("settings.saveFailed")}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        {toggles.slice(0, ai ? toggles.length : 1).map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 border-t border-(--line) py-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{item.label}</span>
              <span className="text-[13px] leading-snug text-(--muted)">{item.note}</span>
            </span>
            <Switch label={item.label} checked={item.checked} onChange={item.onChange} />
          </div>
        ))}
        {ai ? null : (
          <p role="note" className="m-0 border-t border-(--line) py-3 text-[13px] text-(--muted)">
            {t("settings.later")}
          </p>
        )}
      </div>

      {channel.id === "tg" ? <TelegramButtons channel={channel} patch={patch} /> : null}

      {aiActive ? (
        <div className="flex flex-col gap-2.5 border-t border-(--line) pt-3.5">
          <label htmlFor={modeId} className="text-[15px] font-semibold">
            {t("settings.modeLabel")}
          </label>
          <select
            id={modeId}
            value={channel.mode}
            onChange={(e) => patch({ mode: e.target.value as ChannelConfig["mode"] })}
            className="min-h-[52px] w-full rounded-[14px] border-2 border-(--line-strong) bg-white px-3.5 text-[15px] font-semibold"
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {t(`mode.${m}.label`)}
              </option>
            ))}
          </select>
          <div className="text-[13px] text-(--muted)">{t(`mode.${mode}.hint`)}</div>

          <label htmlFor={greetingId} className="mt-1.5 text-[15px] font-semibold">
            {t("settings.greeting")}
          </label>
          <textarea
            id={greetingId}
            rows={3}
            value={greeting ?? channel.greeting}
            onChange={(e) => setGreeting(e.target.value)}
            onBlur={() => {
              if (greeting !== null && greeting !== channel.greeting) patch({ greeting });
              setGreeting(null);
            }}
            className="w-full resize-y rounded-xl border-2 border-(--line-strong) px-3.5 py-3 text-[15px] leading-snug"
          />

          <div className="mt-1.5 text-[15px] font-semibold">{t("settings.handoffTitle")}</div>
          {(["negative", "payment", "human"] as const).map((key) => [key, t(`settings.handoff.${key}`)] as const).map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-4">
              <span className="text-sm">{label}</span>
              <Switch label={label} checked={channel.handoff[key]} onChange={(v) => patch({ handoff: { [key]: v } })} />
            </div>
          ))}
        </div>
      ) : null}

      {isConnectable(channel) && (channel.lastError || needsRebind(channel)) ? (
        <div className="border-t border-(--line) pt-3.5">
          <ConnectForm channel={channel} onDone={onDone} />
        </div>
      ) : null}

      {disconnect.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {errors.channel(disconnect.error, t("settings.disconnectFailed"))}
        </p>
      ) : null}
      {confirmOff ? <p id={warningId} className="m-0 text-[13px] text-(--muted)">{t("settings.disconnectWarning")}</p> : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-(--line) pt-3.5">
        <div className="min-w-[200px] flex-1 text-[13px] text-(--muted)">{t("settings.key", { key: channel.maskedSecret ?? "••••••••••••" })}</div>
        {confirmOff ? (
          <>
            <PrimaryButton aria-describedby={warningId} disabled={disconnect.isPending} onClick={() => disconnect.mutate(channel.id)}>
              {disconnect.isPending ? t("settings.disconnecting") : t("settings.confirmDisconnect")}
            </PrimaryButton>
            <SecondaryButton ref={keepButton} aria-describedby={warningId} onClick={() => setConfirmOff(false)}>
              {t("settings.keep")}
            </SecondaryButton>
          </>
        ) : (
          <SecondaryButton ref={offButton} onClick={() => setConfirmOff(true)}>
            {t("settings.disconnect")}
          </SecondaryButton>
        )}
      </div>
    </>
  );
}

export function ChannelsScreen() {
  const t = useT("channels");
  const name = useChannelName();
  const q = useChannels();
  const [selectedId, setSelectedId] = useState<ChannelId>("tg");
  const channels = q.data;
  const cur = channels?.find((c) => c.id === selectedId) ?? channels?.[0];
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  /** Після підключення / відключення кнопка, що мала фокус, зникає: фокус на заголовок каналу. */
  const done = (message: string) => {
    setNotice(message);
    heading.current?.focus();
  };

  const connectedCount = channels?.filter((c) => c.connected).length ?? 0;
  const aiCount = channels?.filter((c) => c.connected && c.ai && hasAi(c)).length ?? 0;
  const curAi = !!cur && hasAi(cur);
  const preview = cur ? buildChannelPreview(curAi ? cur : { ...cur, ai: false }, t("preview.connectFirst")) : [];

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={channels ? t("summary", { connected: connectedCount, total: channels.length, ai: aiCount }) : t("subtitle")}
      />
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {channels && cur ? (
          <>
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === cur.id}
                  onClick={() => {
                    setSelectedId(c.id);
                    setNotice("");
                  }}
                  className={`flex min-h-[72px] cursor-pointer items-center gap-3 rounded-2xl border-2 bg-white p-3.5 text-left text-(--ink) ${c.id === cur.id ? "border-(--accent)" : "border-[#E4DFEC]"}`}
                >
                  <span aria-hidden="true" className="flex size-11 flex-none items-center justify-center rounded-full bg-[#EADCF2] text-sm font-semibold text-[#4A2260]">
                    {c.icon}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-[15px] font-semibold">{name(c)}</span>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={c.connected ? "ok" : "neutral"} className="!rounded-md !px-2 !py-0.5 !text-xs">
                        {c.connected ? t("connected") : t("notConnected")}
                      </Badge>
                      {c.lastError ? (
                        <Badge tone="wait" className="!rounded-md !px-2 !py-0.5 !text-xs">
                          {t("error")}
                        </Badge>
                      ) : null}
                      {c.connected && c.ai && hasAi(c) ? (
                        <Badge tone="vip" className="!rounded-md !px-2 !py-0.5 !text-xs">
                          AI
                        </Badge>
                      ) : null}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-start gap-6">
              <Card className="flex flex-[999_1_460px] flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
                    {name(cur)}
                  </h2>
                  <Badge tone={cur.connected ? "ok" : "neutral"}>{cur.connected ? t("connected") : t("notConnected")}</Badge>
                </div>
                <div className="text-sm text-(--muted)">{t(`meta.${cur.id}.description`)}</div>
                <div role="status" data-testid="channel-status" className={notice ? "rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]" : "sr-only"}>
                  {notice}
                </div>
                <AccountStatus channel={cur} />
                {cur.connected ? (
                  <ChannelSettings key={cur.id} channel={cur} onDone={done} />
                ) : isConnectable(cur) ? (
                  <ConnectForm key={cur.id} channel={cur} onDone={done} />
                ) : (
                  <p role="note" className="rounded-xl bg-(--page) px-3.5 py-3 text-sm">
                    {t(`meta.${cur.id}.how`)}
                  </p>
                )}
              </Card>

              <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
                <Card as="div" className="flex flex-col gap-3">
                  <h2 className="text-lg font-semibold">{t("preview.title")}</h2>
                  <div className="flex min-h-[120px] flex-col gap-2 rounded-[14px] bg-(--page) p-3" aria-label={t("preview.label")} role="log">
                    {preview.map((m, i) => (
                      <div
                        key={`${cur.id}-${i}`}
                        className={`max-w-[85%] rounded-[14px] px-3 py-2 text-[13px] leading-snug ${
                          m.from === "bot"
                            ? "self-start bg-(--accent) text-white"
                            : m.from === "manager"
                              ? "self-start bg-[#E9E6EF] text-(--ink)"
                              : "self-end bg-white text-(--ink)"
                        }`}
                      >
                        {m.text}
                      </div>
                    ))}
                  </div>
                  {curAi && cur.connected && cur.ai && cur.booking ? (
                    <div className="rounded-xl bg-[#E3E9FB] px-3.5 py-3 text-[13px] leading-snug text-[#223A8C]">
                      {t("preview.booked")}
                      <br />
                      <Link href="/beauty/calendar" className="inline-flex min-h-11 items-center font-semibold text-[#223A8C] underline">
                        {t("preview.openCalendar")}
                      </Link>
                    </div>
                  ) : null}
                  {cur.connected && cur.inbox ? (
                    <div className="rounded-xl bg-[#FFF1CC] px-3.5 py-3 text-[13px] leading-snug text-[#5C3900]">
                      {curAi ? t("preview.newRequest") : t("preview.newMessage")}{" "}
                      <Link href={curAi ? "/beauty/ai" : "/beauty/inbox"} className="inline-flex min-h-11 items-center font-semibold text-[#5C3900] underline">
                        {curAi ? t("preview.openRequests") : t("preview.openInbox")}
                      </Link>
                    </div>
                  ) : null}
                </Card>
                <Card as="div" className="flex flex-col gap-2">
                  <h2 className="text-lg font-semibold">{t("notify.title")}</h2>
                  <div className="text-[13px] leading-snug text-(--muted)">
                    {t("notify.text")}
                  </div>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-(--muted)">{t("notify.where")}</span><span className="font-semibold">{t("notify.whereValue")}</span></div>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-(--muted)">{t("notify.when")}</span><span className="font-semibold">{t("notify.whenValue")}</span></div>
                </Card>
              </aside>
            </div>
          </>
        ) : null}
      </QueryState>
    </>
  );
}
