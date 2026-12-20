"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canUseInbox } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { aiStateView, channelLabel, INBOX_CHANNEL_FILTERS, INBOX_PERIODS, inPeriod, isCallbackPreview, isHandled, type InboxPeriod, previewText, stamp } from "../inbox-logic";
import { useAiChannel, useConversations } from "../hooks/use-inbox";
import { useLocations } from "../hooks/use-beauty-admin";
import type { ConversationFilter, ConversationSummary } from "../types";
import { ChannelTag, ConversationThread } from "./inbox-thread";
import { Badge, Card, EmptyState, FIELD_INPUT, FIELD_LABEL, PageHeader, QueryState } from "./ui";

function ConversationRow({ c, selected, timezone, ai, onOpen }: { c: ConversationSummary; selected: boolean; timezone?: string; ai: boolean; onOpen: () => void }) {
  const t = useT("inbox");
  const f = useFormat();
  const state = aiStateView(c, timezone, undefined, ai, t, f);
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
              <span className="sr-only">{t("unread", { count: c.unreadCount })}</span>
            </span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-1 text-xs text-(--muted)">
          <ChannelTag channel={c.channel} />
          {c.location ? <span>· {c.location.name}</span> : null}
        </span>
        <span className="line-clamp-2 text-sm break-words">
          {isCallbackPreview(c.lastMessagePreview) ? null : <span className="text-(--muted)">{t(`sender.${c.lastMessageSenderType}`)}: </span>}
          {previewText(c.lastMessagePreview, t)}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--muted)">
          <time dateTime={c.lastMessageAt}>{stamp(c.lastMessageAt, timezone, undefined, f)}</time>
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
  const t = useT("inbox");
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
        title={t("title")}
        subtitle={t("subtitle")}
      />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className={`flex min-w-0 flex-col gap-3 ${selectedId ? "hidden lg:flex" : ""}`}>
          <div className="flex gap-1 rounded-xl bg-(--surface-container) p-1" role="group" aria-label={t("filter.label")}>
            <Seg pressed={view === "needs_reply"} onClick={() => setView("needs_reply")} grow>
              {needs !== undefined ? t("filter.needsReplyCount", { count: needs }) : t("filter.needsReply")}
            </Seg>
            <Seg pressed={view === "handled"} onClick={() => setView("handled")}>
              {t("filter.handled")}
            </Seg>
            <Seg pressed={view === "all"} onClick={() => setView("all")}>
              {t("filter.all")}
            </Seg>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-location" className={`${FIELD_LABEL} !text-xs`}>
                {t("filter.location")}
              </label>
              <select id="inbox-location" value={locationId} onChange={(e) => setLocationId(e.target.value)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                <option value="">{t("filter.allLocations")}</option>
                {locations.data?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-period" className={`${FIELD_LABEL} !text-xs`}>
                {t("filter.period")}
              </label>
              <select id="inbox-period" value={period} onChange={(e) => setPeriod(e.target.value as InboxPeriod)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                {INBOX_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {t(`period.${p}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 flex min-w-0 flex-col gap-1">
              <label htmlFor="inbox-channel" className={`${FIELD_LABEL} !text-xs`}>
                {t("filter.channel")}
              </label>
              <select id="inbox-channel" value={channelType} onChange={(e) => setChannelType(e.target.value)} className={`${FIELD_INPUT} !min-h-10 !h-10 !text-sm`}>
                <option value="">{t("filter.allChannels")}</option>
                {INBOX_CHANNEL_FILTERS.map((type) => (
                  <option key={type} value={type}>
                    {channelLabel(type, t)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <QueryState isPending={list.isPending} isError={list.isError} onRetry={() => list.refetch()}>
            <Card as="div" className="overflow-hidden !p-0">
              {items.length > 0 ? (
                <ul aria-label={t("list.label")} className="m-0 list-none p-0">
                  {items.map((c) => (
                    <ConversationRow key={c.id} c={c} selected={c.id === selectedId} timezone={zoneOf(c)} ai={aiChannel(c.channel.type)} onOpen={() => setSelectedId(c.id)} />
                  ))}
                </ul>
              ) : (
                <div className="p-5">
                  <EmptyState>
                    {clientFiltered || channelType
                      ? t("list.emptyFiltered")
                      : view === "needs_reply"
                        ? t("list.emptyNeedsReply")
                        : t("list.empty")}
                  </EmptyState>
                </div>
              )}
            </Card>
            {clientFiltered && list.data?.nextCursor ? <p className="m-0 text-xs text-(--muted)">{t("filter.loadedOnly")}</p> : null}
          </QueryState>
        </div>

        <div className={`min-w-0 ${selectedId ? "" : "hidden lg:block"}`}>
          {selectedId ? (
            <ConversationThread key={selectedId} id={selectedId} onBack={() => setSelectedId(null)} />
          ) : (
            <Card className="text-sm text-(--muted)">{t("list.pick")}</Card>
          )}
        </div>
      </div>
    </>
  );
}

export function InboxScreen() {
  const t = useT("inbox");
  const { user } = useAuth();
  if (!canUseInbox(user)) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Card>
          <p role="note" className="text-sm">
            {t("forbidden")}
          </p>
        </Card>
      </>
    );
  }
  return <InboxView />;
}
