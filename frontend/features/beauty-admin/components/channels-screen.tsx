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
import { humanizeChannelError, humanizeSyncCommandsError } from "@/features/beauty-auth/errors";
import { stamp, supportsAi } from "../inbox-logic";
import type { ChannelConfig, ChannelId, ChannelPatch } from "../types";
import { AI_MODES, buildChannelPreview } from "./channel-preview";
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

const LAST_ERROR_TEXT: Record<string, string> = {
  token_invalid: "Месенджер відхилив токен, повідомлення не надсилаються. Вставте новий токен.",
  token_missing: "Для каналу не задано токен. Вставте його ще раз.",
  telegram_set_webhook_failed: "Токен збережено, але не вдалося налаштувати доставку повідомлень із Telegram. Збережіть токен ще раз.",
  instagram_subscribe_failed: "Токен збережено, але не вдалося підписати акаунт Instagram на повідомлення. Збережіть токен ще раз.",
};

/** Без `capabilities` (старий backend) - за таблицею §36.1: підключаються лише Telegram та Instagram. */
const isConnectable = (c: ChannelConfig) => c.capabilities?.connectable ?? (c.id === "tg" || c.id === "ig");
/** §36.3: канал спільного webhook без привʼязаного акаунта не отримає повідомлень (ADR-029: перепідключити). */
const needsRebind = (c: ChannelConfig) => c.connected && c.capabilities?.routing === "meta_shared" && c.capabilities.connectable && !c.externalAccountId;

const TYPE_BY_ID: Record<ChannelId, string> = { tg: "telegram", ig: "instagram", fb: "facebook", wa: "whatsapp", vb: "viber", web: "widget" };
const hasAi = (c: ChannelConfig) => supportsAi(TYPE_BY_ID[c.id], c.capabilities);

function AccountStatus({ channel }: { channel: ChannelConfig }) {
  const account = channel.externalAccountLabel ?? channel.externalAccountId;
  const rows: [string, string][] = [];
  if (account) rows.push(["Привʼязаний акаунт", account]);
  if (channel.externalAccountVerifiedAt) rows.push(["Перевірено", stamp(channel.externalAccountVerifiedAt)]);
  if (channel.lastInboundAt) rows.push(["Останнє повідомлення від клієнта", stamp(channel.lastInboundAt)]);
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
          <strong>Помилка каналу{channel.lastErrorAt ? ` (${stamp(channel.lastErrorAt)})` : ""}: </strong>
          {LAST_ERROR_TEXT[channel.lastError] ?? `канал повідомив про помилку (${channel.lastError}).`}
        </div>
      ) : null}
      {needsRebind(channel) ? (
        <p role="note" className="rounded-xl bg-[#FFF1CC] px-3.5 py-2.5 text-sm text-[#5C3900]">
          Акаунт ще не привʼязано, тому повідомлення не надходитимуть. Вставте токен ще раз.
        </p>
      ) : null}
    </>
  );
}

function ConnectForm({ channel, onDone }: { channel: ChannelConfig; onDone: (message: string) => void }) {
  const [secret, setSecret] = useState("");
  const connect = useConnectChannel(() => onDone(channel.connected ? "Токен оновлено" : "Канал підключено"));
  const inputId = useId();
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        connect.mutate({ id: channel.id, secret }, { onSuccess: () => setSecret("") });
      }}
    >
      <div className="text-[15px] font-semibold">{channel.connected ? "Оновити токен" : "Як підключити"}</div>
      <div className="rounded-xl bg-(--page) px-3.5 py-3 text-sm leading-normal">{channel.connectHelp.how}</div>
      <label htmlFor={inputId} className={FIELD_LABEL}>
        {channel.connectHelp.field}
      </label>
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder={channel.connectHelp.placeholder}
        className={FIELD_INPUT}
      />
      <div className="text-[13px] text-(--muted)">
        Ключі зберігаються в зашифрованому вигляді й після підключення показуються лише частково.
      </div>
      {connect.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {humanizeChannelError(connect.error, "Не вдалося підключити канал.")}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={connect.isPending}>
        {connect.isPending ? "Підключаємо…" : channel.connected ? "Зберегти новий токен" : `Підключити ${channel.name}`}
      </PrimaryButton>
    </form>
  );
}

/** §23.10: кнопки в Telegram-чаті й оновлення меню команд бота. Токен бота в UI не показується й не передається. */
function TelegramButtons({ channel, patch }: { channel: ChannelConfig; patch: (p: ChannelPatch) => void }) {
  const sync = useSyncTelegramCommands();
  const assistantNoteId = useId();
  const noteId = useId();
  const flowNoteId = useId();
  const assistantOn = channel.assistantEnabled === true;
  const buttonsOn = assistantOn && channel.buttons !== false;
  const flowOn = buttonsOn && channel.bookingFlow !== false;
  const assistantLabel = "ШІ-асистент у каналі";
  const label = "Кнопки в чаті";
  const flowLabel = "Покроковий запис";
  return (
    <div data-testid="telegram-buttons" className="flex flex-col gap-2.5 border-t border-(--line) pt-3.5">
      <div className="flex items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{assistantLabel}</span>
          <span id={assistantNoteId} className="text-[13px] leading-snug text-(--muted)">
            Бот у Telegram відповідає клієнтам і веде запис. Вимкнено — бот не користується ШІ-асистентом у цьому каналі.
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
              ? "Бот додає кнопки під повідомленнями: підтвердити запис, обрати час, скасувати візит. Вимкнено — бот підкаже, що написати текстом."
              : "Кнопки діють лише тоді, коли для каналу ввімкнено чат-асистента. Зараз він вимкнений."}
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
              ? "Клієнт обирає послугу, спеціаліста, заклад і час кнопками, без ШІ на кроках. Вимкнено — запис ведеться у вільній розмові."
              : "Покроковий запис потребує ввімкненого ШІ-асистента та кнопок у чаті."}
          </span>
        </span>
        <span aria-describedby={flowNoteId}>
          <Switch label={flowLabel} checked={flowOn} disabled={!buttonsOn} onChange={(v) => patch({ bookingFlow: v })} />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SecondaryButton disabled={sync.isPending || !channel.connected} onClick={() => sync.mutate(channel.id)}>
          {sync.isPending ? "Оновлюємо…" : "Оновити меню команд бота"}
        </SecondaryButton>
        <span className="min-w-[200px] flex-1 text-[13px] text-(--muted)">
          Оновіть, якщо змінився токен бота або в Telegram не видно команд /start, /my, /cancel.
        </span>
      </div>
      {sync.isSuccess ? (
        <p role="status" className="rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">
          Меню команд бота оновлено.
        </p>
      ) : null}
      {sync.isError ? (
        <p role="alert" className="rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">
          {humanizeSyncCommandsError(sync.error)}
        </p>
      ) : null}
    </div>
  );
}

function ChannelSettings({ channel, onDone }: { channel: ChannelConfig; onDone: (message: string) => void }) {
  const update = useUpdateChannel();
  const disconnect = useDisconnectChannel(() => onDone("Канал відключено"));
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
  const mode = AI_MODES.find((m) => m.id === channel.mode) ?? AI_MODES[0];

  const toggles: { label: string; note: string; checked: boolean; onChange: (v: boolean) => void }[] = [
    { label: "Приймати повідомлення в єдиний ящик", note: ai ? "Повідомлення з каналу зʼявляються в розділі «AI-асистент → Заявки»." : "Повідомлення з каналу зʼявляються в розділі «Розмови».", checked: channel.inbox, onChange: (v) => patch({ inbox: v }) },
    { label: "Запис клієнтів через канал", note: "Клієнт обирає заклад, майстра, послугу й час прямо в чаті. Запис потрапляє в календар.", checked: channel.booking, onChange: (v) => patch({ booking: v }) },
    { label: "AI-агент спілкується з клієнтами", note: "Відповідає про ціни, акції та вільний час, пропонує запис.", checked: channel.ai, onChange: (v) => patch({ ai: v }) },
  ];

  return (
    <>
      {update.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          Не вдалося зберегти зміни.
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        {toggles.slice(0, ai ? toggles.length : 1).map((t) => (
          <div key={t.label} className="flex items-center justify-between gap-4 border-t border-(--line) py-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{t.label}</span>
              <span className="text-[13px] leading-snug text-(--muted)">{t.note}</span>
            </span>
            <Switch label={t.label} checked={t.checked} onChange={t.onChange} />
          </div>
        ))}
        {ai ? null : (
          <p role="note" className="m-0 border-t border-(--line) py-3 text-[13px] text-(--muted)">
            AI-агент і запис клієнтів через цей канал будуть пізніше.
          </p>
        )}
      </div>

      {channel.id === "tg" ? <TelegramButtons channel={channel} patch={patch} /> : null}

      {aiActive ? (
        <div className="flex flex-col gap-2.5 border-t border-(--line) pt-3.5">
          <label htmlFor={modeId} className="text-[15px] font-semibold">
            Як діє AI-агент
          </label>
          <select
            id={modeId}
            value={channel.mode}
            onChange={(e) => patch({ mode: e.target.value as ChannelConfig["mode"] })}
            className="min-h-[52px] w-full rounded-[14px] border-2 border-(--line-strong) bg-white px-3.5 text-[15px] font-semibold"
          >
            {AI_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <div className="text-[13px] text-(--muted)">{mode.hint}</div>

          <label htmlFor={greetingId} className="mt-1.5 text-[15px] font-semibold">
            Привітання клієнту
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

          <div className="mt-1.5 text-[15px] font-semibold">Передавати розмову менеджеру</div>
          {(
            [
              ["negative", "Скарга або негативний відгук"],
              ["payment", "Питання про оплату й повернення коштів"],
              ["human", "Клієнт просить звʼязати з людиною"],
            ] as const
          ).map(([key, label]) => (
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
          {humanizeChannelError(disconnect.error, "Не вдалося відключити канал.")}
        </p>
      ) : null}
      {confirmOff ? <p id={warningId} className="m-0 text-[13px] text-(--muted)">Токен і привʼязку акаунта буде видалено. Розмови залишаться.</p> : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-(--line) pt-3.5">
        <div className="min-w-[200px] flex-1 text-[13px] text-(--muted)">Ключ підключення: {channel.maskedSecret ?? "••••••••••••"}</div>
        {confirmOff ? (
          <>
            <PrimaryButton aria-describedby={warningId} disabled={disconnect.isPending} onClick={() => disconnect.mutate(channel.id)}>
              {disconnect.isPending ? "Відключаємо…" : "Так, відключити"}
            </PrimaryButton>
            <SecondaryButton ref={keepButton} aria-describedby={warningId} onClick={() => setConfirmOff(false)}>
              Залишити
            </SecondaryButton>
          </>
        ) : (
          <SecondaryButton ref={offButton} onClick={() => setConfirmOff(true)}>
            Відключити канал
          </SecondaryButton>
        )}
      </div>
    </>
  );
}

export function ChannelsScreen() {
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
  const preview = cur ? buildChannelPreview(curAi ? cur : { ...cur, ai: false }) : [];

  return (
    <>
      <PageHeader
        title="Канали"
        subtitle={channels ? `Підключено ${connectedCount} з ${channels.length} · AI відповідає у ${aiCount}` : "Канали зв’язку з клієнтами"}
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
                    <span className="text-[15px] font-semibold">{c.name}</span>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={c.connected ? "ok" : "neutral"} className="!rounded-md !px-2 !py-0.5 !text-xs">
                        {c.connected ? "Підключено" : "Не підключено"}
                      </Badge>
                      {c.lastError ? (
                        <Badge tone="wait" className="!rounded-md !px-2 !py-0.5 !text-xs">
                          Помилка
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
                    {cur.name}
                  </h2>
                  <Badge tone={cur.connected ? "ok" : "neutral"}>{cur.connected ? "Підключено" : "Не підключено"}</Badge>
                </div>
                <div className="text-sm text-(--muted)">{cur.description}</div>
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
                    {cur.connectHelp.how}
                  </p>
                )}
              </Card>

              <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
                <Card as="div" className="flex flex-col gap-3">
                  <h2 className="text-lg font-semibold">Так це бачить клієнт</h2>
                  <div className="flex min-h-[120px] flex-col gap-2 rounded-[14px] bg-(--page) p-3" aria-label="Попередній перегляд розмови" role="log">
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
                      Запис створено в чаті й одразу зʼявився в календарі майстра.
                      <br />
                      <Link href="/beauty/calendar" className="inline-flex min-h-11 items-center font-semibold text-[#223A8C] underline">
                        Переглянути в календарі
                      </Link>
                    </div>
                  ) : null}
                  {cur.connected && cur.inbox ? (
                    <div className="rounded-xl bg-[#FFF1CC] px-3.5 py-3 text-[13px] leading-snug text-[#5C3900]">
                      {curAi ? "Нова заявка зʼявиться в розділі «AI-асистент → Заявки»." : "Нове повідомлення зʼявиться в розділі «Розмови»."}{" "}
                      <Link href={curAi ? "/beauty/ai" : "/beauty/inbox"} className="inline-flex min-h-11 items-center font-semibold text-[#5C3900] underline">
                        {curAi ? "Відкрити заявки" : "Відкрити розмови"}
                      </Link>
                    </div>
                  ) : null}
                </Card>
                <Card as="div" className="flex flex-col gap-2">
                  <h2 className="text-lg font-semibold">Сповіщення персоналу</h2>
                  <div className="text-[13px] leading-snug text-(--muted)">
                    Адміністратор отримає сповіщення про нове повідомлення, запис через канал або розмову, яку AI передав людині.
                  </div>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-(--muted)">Куди</span><span className="font-semibold">Telegram адміністратора</span></div>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-(--muted)">Коли</span><span className="font-semibold">Завжди, у робочі години</span></div>
                </Card>
              </aside>
            </div>
          </>
        ) : null}
      </QueryState>
    </>
  );
}
