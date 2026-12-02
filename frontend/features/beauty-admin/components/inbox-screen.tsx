"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canUseInbox } from "@/features/beauty-auth/permissions";
import { aiStateView, channelLabel, INBOX_CHANNEL_FILTERS, inPeriod, isCallbackPreview, isHandled, PERIOD_OPTIONS, type InboxPeriod, previewText, SENDER_LABEL, stamp } from "../inbox-logic";
import { useAiChannel, useConversations } from "../hooks/use-inbox";
import { useLocations } from "../hooks/use-beauty-admin";
import type { ConversationFilter, ConversationSummary } from "../types";
import { ChannelTag, ConversationThread } from "./inbox-thread";
import { Badge, Card, EmptyState, FIELD_INPUT, FIELD_LABEL, PageHeader, QueryState } from "./ui";

function ConversationRow({ c, selected, timezone, ai, onOpen }: { c: ConversationSummary; selected: boolean; timezone?: string; ai: boolean; onOpen: () => void }) {
  const state = aiStateView(c, timezone, undefined, ai);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={`flex min-h-11 w-full cursor-pointer flex-col gap-1 border-0 border-t border-(--line) px-3 py-3 text-left first:border-t-0 ${selected ? "bg-(--tint)" : "bg-white hover:bg-(--page)"}`}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 text-[15px] font-semibold break-words">{c.title}</span>
          {c.unreadCount > 0 ? (
            <span className="flex-none rounded-full bg-(--accent) px-2 text-[13px] font-bold text-white">
              <span aria-hidden="true">{c.unreadCount}</span>
              <span className="sr-only">непрочитаних: {c.unreadCount}</span>
            </span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-1 text-xs text-(--muted)">
          <ChannelTag channel={c.channel} />
          {c.location ? <span>· {c.location.name}</span> : null}
        </span>
        <span className="line-clamp-2 text-sm break-words">
          {isCallbackPreview(c.lastMessagePreview) ? null : <span className="text-(--muted)">{SENDER_LABEL[c.lastMessageSenderType]}: </span>}
          {previewText(c.lastMessagePreview)}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--muted)">
          <time dateTime={c.lastMessageAt}>{stamp(c.lastMessageAt, timezone)}</time>
          <Badge tone={state.tone} className="!px-2 !py-0.5 !text-xs">
            {state.label}
          </Badge>
        </span>
      </button>
    </li>
  );
}

function Seg({ pressed, onClick, grow, children }: { pressed: boolean; onClick: () => void; grow?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-10 min-w-0 cursor-pointer rounded-lg border-0 px-2 text-xs leading-tight font-semibold sm:whitespace-nowrap ${grow ? "flex-[1.6]" : "flex-1"} ${pressed ? "bg-(--accent) text-white" : "bg-transparent text-(--ink) hover:bg-(--surface-container-high)"}`}
    >
      {children}
    </button>
  );
}

function InboxView() {
  const [view, setView] = useState<ConversationFilter | "handled">("needs_reply");
  const [period, setPeriod] = useState<InboxPeriod>("all");
  const [locationId, setLocationId] = useState("");
  const [channelType, setChannelType] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const locations = useLocations();
  const aiChannel = useAiChannel();
  // «Опрацьовано» і період бекенд не підтримує: вантажимо «Усі» й фільтруємо завантажену сторінку на клієнті.
  const filter: ConversationFilter = view === "needs_reply" ? "needs_reply" : "all";
  const list = useConversations(filter, locationId, true, channelType);
  const needs = list.data?.meta.needsReplyCount;
  const zoneOf = (c: ConversationSummary) => locations.data?.find((l) => l.id === c.location?.id)?.timezone;
  const items = (list.data?.items ?? []).filter((c) => (view !== "handled" || isHandled(c)) && inPeriod(c.lastMessageAt, period, zoneOf(c)));
  const clientFiltered = view === "handled" || period !== "all";
  const selectedGone = selectedId !== null && list.data !== undefined && !items.some((c) => c.id === selectedId);
  if (selectedGone && clientFiltered) setSelectedId(null);

  return (
    <>
      <PageHeader
        title="Розмови"
        subtitle="Повідомлення клієнтів з каналів. Список оновлюється сам кожні 10 секунд."
      />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className={`flex min-w-0 flex-col gap-3 ${selectedId ? "hidden lg:flex" : ""}`}>
          <div className="flex gap-1 rounded-xl bg-(--surface-container) p-1" role="group" aria-label="Фільтр розмов">
            <Seg pressed={view === "needs_reply"} onClick={() => setView("needs_reply")} grow>
              Потрібна відповідь{needs !== undefined ? ` (${needs})` : ""}
            </Seg>
            <Seg pressed={view === "handled"} onClick={() => setView("handled")}>
              Опрацьовано
            </Seg>
            <Seg pressed={view === "all"} onClick={() => setView("all")}>
              Усі
            </Seg>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-location" className={`${FIELD_LABEL} !text-xs`}>
                Заклад
              </label>
              <select id="inbox-location" value={locationId} onChange={(e) => setLocationId(e.target.value)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                <option value="">Усі заклади</option>
                {locations.data?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-period" className={`${FIELD_LABEL} !text-xs`}>
                Період
              </label>
              <select id="inbox-period" value={period} onChange={(e) => setPeriod(e.target.value as InboxPeriod)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-channel" className={`${FIELD_LABEL} !text-xs`}>
                Канал
              </label>
              <select id="inbox-channel" value={channelType} onChange={(e) => setChannelType(e.target.value)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                <option value="">Усі канали</option>
                {INBOX_CHANNEL_FILTERS.map((t) => (
                  <option key={t} value={t}>
                    {channelLabel(t)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <QueryState isPending={list.isPending} isError={list.isError} onRetry={() => list.refetch()}>
            <Card as="div" className="overflow-hidden !p-0">
              {items.length > 0 ? (
                <ul aria-label="Список розмов" className="m-0 list-none p-0">
                  {items.map((c) => (
                    <ConversationRow key={c.id} c={c} selected={c.id === selectedId} timezone={zoneOf(c)} ai={aiChannel(c.channel.type)} onOpen={() => setSelectedId(c.id)} />
                  ))}
                </ul>
              ) : (
                <div className="p-5">
                  <EmptyState>
                    {clientFiltered || channelType
                      ? "За вибраними фільтрами розмов немає"
                      : view === "needs_reply"
                        ? "Немає розмов, що чекають на відповідь. Коли ШІ передасть розмову адміністратору, вона з'явиться тут."
                        : "Розмов поки немає."}
                  </EmptyState>
                </div>
              )}
            </Card>
            {clientFiltered && list.data?.nextCursor ? <p className="m-0 text-xs text-(--muted)">Фільтр діє на завантажені розмови.</p> : null}
          </QueryState>
        </div>

        <div className={`min-w-0 ${selectedId ? "" : "hidden lg:block"}`}>
          {selectedId ? (
            <ConversationThread key={selectedId} id={selectedId} onBack={() => setSelectedId(null)} />
          ) : (
            <Card className="text-sm text-(--muted)">Оберіть розмову зі списку, щоб побачити повідомлення й відповісти клієнту.</Card>
          )}
        </div>
      </div>
    </>
  );
}

export function InboxScreen() {
  const { user } = useAuth();
  if (!canUseInbox(user)) {
    return (
      <>
        <PageHeader title="Розмови" />
        <Card>
          <p role="note" className="text-sm">
            Розмови клієнтів доступні лише власнику й адміністратору.
          </p>
        </Card>
      </>
    );
  }
  return <InboxView />;
}
