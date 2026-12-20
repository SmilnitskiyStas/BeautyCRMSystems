"use client";

import { useState } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useAddClientNote, useClient, useClients } from "../hooks/use-beauty-admin";
import { cancelledByLabel, isClientTelegramCancel } from "../cancellation";
import { initials } from "../format";
import { ClientPhoneCard } from "./client-phone-card";
import { ContactPreferencesCard } from "./contact-preferences-card";
import { useKpiItems } from "./kpi-items";
import { ClientCouponsCard, MarketingConsentCard } from "./marketing-consent-card";
import type { ClientProfile } from "../types";
import {
  Avatar,
  Badge,
  Card,
  CLIENT_TAG_TONE,
  FIELD_INPUT,
  FIELD_LABEL,
  KeyValue,
  KpiGrid,
  PrimaryButton,
  PageHeader,
  ProgressBar,
  QueryState,
  RowLink,
  SecondaryButton,
  Table,
  TD,
  Tabs,
  TextLink,
  type Tone,
} from "./ui";

export function ClientsListScreen() {
  const t = useT("clients");
  const clients = useClients();
  const fmt = useFormat();
  const longDay = (ymd: string) => fmt.calendarDate(ymd, { day: "numeric", month: "long" });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <QueryState isPending={clients.isPending} isError={clients.isError} onRetry={() => clients.refetch()}>
        <Card className="flex flex-col">
          {clients.data?.map((c) => {
            const tag = CLIENT_TAG_TONE[c.tag];
            return (
              <div key={c.id} className="flex items-center gap-3 border-t border-(--line) py-2.5 first:border-t-0">
                <Avatar text={initials(c.name)} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <RowLink href={`/beauty/clients/${c.id}`}>
                    <span className="text-[15px] font-semibold no-underline">{c.name}</span>
                  </RowLink>
                  <span className="text-[13px] text-(--muted)">{c.lastVisit
                      ? t("list.lastVisit", { visits: c.visits, date: longDay(c.lastVisit) })
                      : c.visits > 0
                        ? t("list.visits", { visits: c.visits })
                        : t("list.noVisits")}</span>
                </span>
                <Badge tone={tag} className="flex-none">
                  {t(`tag.${c.tag}`)}
                </Badge>
              </div>
            );
          })}
        </Card>
      </QueryState>
    </>
  );
}

type Tab = "visits" | "promos" | "notes";
const VISIT_TONE: Record<ClientProfile["visits"][number]["status"], Tone> = {
  completed: "ok",
  planned: "now",
  cancelled: "neutral",
  no_show: "neutral",
};

function NoteForm({ clientId }: { clientId: string }) {
  const t = useT("clients");
  const [text, setText] = useState("");
  const add = useAddClientNote(clientId);
  return (
    <form
      className="mt-1 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        add.mutate(text.trim(), { onSuccess: () => setText("") });
      }}
    >
      <label htmlFor="note" className={FIELD_LABEL}>
        {t("note.label")}
      </label>
      <input
        id="note"
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("note.placeholder")}
        className={FIELD_INPUT}
      />
      <div>
        <PrimaryButton type="submit" disabled={add.isPending || !text.trim()}>
          {add.isPending ? t("saving") : t("note.add")}
        </PrimaryButton>
      </div>
      {add.isError ? (
        <p role="alert" className="text-sm text-[#8A1F1F]">
          {t("note.error")}
        </p>
      ) : null}
    </form>
  );
}

export function ClientProfileScreen({ id }: { id: string }) {
  const t = useT("clients");
  const tc = useT("calendar");
  const [tab, setTab] = useState<Tab>("visits");
  const q = useClient(id);
  const c = q.data;
  const fmt = useFormat();
  const kpiItems = useKpiItems();
  const longDay = (ymd: string) => fmt.calendarDate(ymd.slice(0, 10), { day: "numeric", month: "long" });

  return (
    <>
      <TextLink href="/beauty/clients">{t("profile.back")}</TextLink>
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {c === null ? (
          <Card>
            <p className="text-sm">{t("profile.notFound")}</p>
          </Card>
        ) : c ? (
          <>
            <Card className="flex flex-wrap items-center gap-5 p-6">
              <span
                aria-hidden="true"
                className="beauty-display flex size-[72px] flex-none items-center justify-center rounded-full bg-[#EADCF2] text-2xl font-semibold text-[#4A2260]"
              >
                {initials(c.name)}
              </span>
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="beauty-display text-[26px] font-semibold">{c.name}</h1>
                  <Badge tone={CLIENT_TAG_TONE[c.tag]}>{t(`tag.${c.tag}`)}</Badge>
                </div>
                <div className="text-sm text-(--muted)">{c.contactLine || t("profile.noContacts")}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <PrimaryButton href="/book">{t("profile.book")}</PrimaryButton>
                <SecondaryButton>{t("profile.write")}</SecondaryButton>
              </div>
            </Card>

            <KpiGrid
              items={[
                ...kpiItems(c.kpis),
                { label: t("profile.cancelled"), value: String(c.cancelledCount), note: t("profile.cancelledByClient", { count: c.cancelledByClientCount }) },
              ]}
              min={200}
            />

            <div className="flex flex-wrap items-start gap-6">
              <Card className="flex flex-[999_1_560px] flex-col gap-4">
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { id: "visits", label: t("profile.tabVisits") },
                    { id: "promos", label: t("profile.tabPromos") },
                    { id: "notes", label: t("profile.tabNotes") },
                  ]}
                />
                {tab === "visits" ? (
                  <Table headers={[t("profile.colDate"), t("profile.colService"), t("profile.colSpecialist"), t("profile.colLocation"), t("profile.colSum"), t("profile.colStatus")]} minWidth={600}>
                    {c.visits.map((v) => (
                      <tr key={v.id} className="border-t border-(--line)">
                        <td className={`${TD} font-semibold`}>{`${longDay(v.startsAt)}, ${v.startsAt.slice(11, 16)}`}</td>
                        <td className={TD}>
                          {v.serviceName}
                          {v.viaPromo ? <Badge tone="promo" className="ml-2 !px-1.5 !py-0.5 !text-xs">{t("profile.promoBadge")}</Badge> : null}
                          {v.viaCoupon ? (
                            <Badge tone="vip" className="ml-2 !px-1.5 !py-0.5 !text-xs">
                              <span data-testid="visit-coupon">{v.couponDiscount === undefined
                                  ? t("profile.coupon")
                                  : t("profile.couponDiscount", { discount: v.couponDiscount === null ? "—" : `−${fmt.money(v.couponDiscount)}` })}</span>
                            </Badge>
                          ) : null}
                        </td>
                        <td className={TD}>
                          <RowLink href={`/beauty/staff/${v.specialistId}`}>{v.specialistName}</RowLink>
                        </td>
                        <td className={`${TD} text-(--muted)`}>{v.locationName}</td>
                        <td className={`${TD} font-semibold`}>{fmt.moneyOrDash(v.price)}</td>
                        <td className={TD}>
                          <Badge tone={VISIT_TONE[v.status]}>{t(`visitStatus.${v.status}`)}</Badge>
                          {v.status === "cancelled" ? (
                            <div className="mt-1.5 flex flex-col gap-0.5 text-[13px] text-(--muted)" data-testid="visit-cancel-info">
                              <span>{isClientTelegramCancel(v) ? tc("cancelledBy.clientTelegram") : cancelledByLabel(v.cancelledBy, tc)}</span>
                              {v.cancelledAt ? <span>{fmt.dateTime(v.cancelledAt, v.timezone)}</span> : null}
                              {v.cancelReason && !isClientTelegramCancel(v) ? <span>{t("profile.reason", { reason: v.cancelReason })}</span> : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </Table>
                ) : null}
                {tab === "promos" ? (
                  <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                    {c.promos.map((p) => (
                      <li key={p.id} className="flex flex-wrap justify-between gap-3 rounded-xl border border-(--line) p-3.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[15px] font-semibold">{p.name}</span>
                          <span className="text-[13px] text-(--muted)">{p.state ? t(`profile.promoState.${p.state}`, { date: longDay(p.date) }) : longDay(p.date)}</span>
                        </div>
                        <span className="font-semibold text-(--promo)">{p.saved === null ? "—" : `${p.state ? "−" : ""}${fmt.money(p.saved)}`}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {tab === "notes" ? (
                  <div className="flex flex-col gap-2.5">
                    {c.notes.map((n) => (
                      <div key={n.id} className="flex flex-col gap-1 rounded-xl bg-(--page) p-3.5">
                        <span className="text-sm">{n.text}</span>
                        <span className="text-xs text-(--muted)">{n.createdAt ? [n.author, longDay(n.createdAt)].filter(Boolean).join(" · ") : t("note.adminNow")}</span>
                      </div>
                    ))}
                    <NoteForm clientId={c.id} />
                  </div>
                ) : null}
              </Card>

              <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
                <Card as="div" className="flex flex-col gap-2.5">
                  <h2 className="text-lg font-semibold">{t("profile.preferences")}</h2>
                  {c.preferences.map((p) => (
                    <KeyValue key={p.label} label={p.label} value={p.value} />
                  ))}
                </Card>
                {c.phoneInfo ? <ClientPhoneCard clientId={c.id} info={c.phoneInfo} /> : null}
                <ContactPreferencesCard clientId={c.id} />
                <MarketingConsentCard clientId={c.id} />
                <ClientCouponsCard clientId={c.id} />
                {c.warning ? (
                  <div role="note" className="rounded-2xl bg-[#FFF1CC] p-4 text-sm leading-snug text-[#5C3900]">
                    <strong>{t("profile.warning")}</strong> {c.warning}
                  </div>
                ) : null}
                <Card as="div" className="flex flex-col gap-2.5">
                  <h2 className="text-lg font-semibold">{t("profile.loyalty")}</h2>
                  <KeyValue label={t("profile.balance")} value={c.loyalty ? t("profile.points", { points: c.loyalty.balance }) : "—"} />
                  <div className="text-[13px] text-(--muted)">{c.loyalty ? t("profile.toNextLevel", { count: c.loyalty.toNextLevel }) : t("profile.loyaltyOff")}</div>
                  <ProgressBar pct={c.loyalty?.progressPct ?? 0} thin />
                </Card>
              </aside>
            </div>
          </>
        ) : null}
      </QueryState>
    </>
  );
}
