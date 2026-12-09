"use client";

import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useLocale, useT } from "@/lib/i18n";
import { INTL_LOCALE } from "@/lib/i18n/config";
import { canManageTeam, canSeeAccessAudit } from "@/features/beauty-auth/permissions";
import { useRevokeTeamInvite, useTeamInvites, useTeamUsers } from "../hooks/use-team";
import { roleTitle } from "../team/logic";
import type { TeamInvite } from "../team/types";
import { AccessAudit } from "./access-audit";
import { ConfirmActionDialog } from "./access-dialogs";
import { TeamInvitePanel } from "./team-invite-panel";
import { UserAccessCard } from "./user-access-card";
import { Badge, Card, EmptyState, PageHeader, PrimaryButton, QueryState, SecondaryButton, TD, Table, Tabs } from "./ui";

type Tab = "team" | "invites" | "audit";

/** «Команда й доступи» (`team.manage = manage`, §30.8): список команди, картка прав, запрошення, журнал (лише директор). */
export function TeamScreen() {
  const t = useT("team");
  const { user } = useAuth();
  const allowed = canManageTeam(user);
  const audit = canSeeAccessAudit(user);
  const [tab, setTab] = useState<Tab>("team");
  const [selected, setSelected] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const users = useTeamUsers(allowed);

  if (!allowed) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Card>
          <p role="note" className="m-0 text-sm">
            {t("noAccess")}
          </p>
        </Card>
      </>
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "team", label: t("tabs.team") },
    { id: "invites", label: t("tabs.invites") },
    ...(audit ? [{ id: "audit" as Tab, label: t("tabs.audit") }] : []),
  ];
  const picked = users.data?.find((u) => u.id === selected) ?? null;

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={inviting ? null : <PrimaryButton onClick={() => { setInviting(true); setTab("team"); }}>{t("invite.button")}</PrimaryButton>}
      />
      {inviting ? <TeamInvitePanel onClose={() => setInviting(false)} /> : null}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "team" ? (
        <>
          <QueryState isPending={users.isPending} isError={users.isError} onRetry={() => void users.refetch()}>
            <Card>
              <Table headers={[t("table.user"), t("fields.role"), t("fields.status"), ""]} minWidth={560}>
                {(users.data ?? []).map((u) => (
                  <tr key={u.id} data-testid="team-row" className="border-t border-(--line)">
                    <td className={TD}>
                      <div className="font-semibold">{u.fullName}</div>
                      <div className="text-[13px] text-(--muted)">{u.email}</div>
                    </td>
                    <td className={TD}>{roleTitle(u.role, t)}</td>
                    <td className={TD}>
                      <Badge tone={u.isActive ? "ok" : "neutral"}>{u.isActive ? t("status.active") : t("status.off")}</Badge>
                    </td>
                    <td className={TD}>
                      <SecondaryButton aria-label={t(u.manageable ? "access.configureAria" : "access.viewAria", { name: u.fullName })} aria-expanded={selected === u.id} onClick={() => setSelected(selected === u.id ? null : u.id)}>
                        {u.manageable ? t("access.button") : t("access.view")}
                      </SecondaryButton>
                    </td>
                  </tr>
                ))}
              </Table>
              {(users.data ?? []).length === 0 ? <EmptyState>{t("empty")}</EmptyState> : null}
            </Card>
          </QueryState>
          {picked ? <UserAccessCard key={picked.id} user={picked} onClose={() => setSelected(null)} /> : null}
        </>
      ) : null}
      {tab === "invites" ? <InvitesList /> : null}
      {tab === "audit" && audit ? <AccessAudit /> : null}
    </>
  );
}

function InvitesList() {
  const t = useT("team");
  const tc = useT("common");
  const locale = useLocale();
  const errorText = useErrorText();
  const q = useTeamInvites();
  const revoke = useRevokeTeamInvite();
  const [target, setTarget] = useState<TeamInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = (q.data ?? []).filter((i) => i.status === "pending");
  return (
    <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => void q.refetch()}>
      <Card>
        {pending.length === 0 ? (
          <EmptyState>{t("invites.empty")}</EmptyState>
        ) : (
          <Table headers={[t("invite.email"), t("fields.role"), t("table.validUntil"), ""]} minWidth={520}>
            {pending.map((i) => (
              <tr key={i.id} data-testid="invite-row" className="border-t border-(--line)">
                <td className={TD}>{i.email}</td>
                <td className={TD}>{roleTitle(i.role, t)}</td>
                <td className={TD}>{new Date(i.expiresAt).toLocaleDateString(INTL_LOCALE[locale])}</td>
                <td className={TD}>
                  <SecondaryButton aria-label={t("invites.cancelAria", { email: i.email })} onClick={() => { setError(null); setTarget(i); }}>
                    {tc("actions.cancel")}
                  </SecondaryButton>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {target ? (
        <ConfirmActionDialog
          title={t("invites.confirmTitle")}
          confirmLabel={t("invites.confirm")}
          busy={revoke.isPending}
          error={error}
          onClose={() => setTarget(null)}
          onConfirm={() =>
            revoke.mutate(target.id, { onSuccess: () => setTarget(null), onError: (e) => setError(errorText.error(e, t("invites.failed"))) })
          }
        >
          <p className="m-0">{t("invites.linkStops", { email: target.email })}</p>
        </ConfirmActionDialog>
      ) : null}
    </QueryState>
  );
}
