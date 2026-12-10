"use client";

import { useT } from "@/lib/i18n";
import type { AccessChange, AccessClamp } from "../team/types";
import { levelLabel, permTitle, roleTitle } from "../team/logic";
import { ModalDialog } from "./modal-dialog";
import { PrimaryButton, SecondaryButton } from "./ui";

/** Список змін «було -> стало» для діалогу підтвердження й журналу. */
export function ChangeList({ changes, testId }: { changes: AccessChange[]; testId?: string }) {
  const t = useT("team");
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid={testId}>
      {changes.map((c) => (
        <li key={c.permission} className="rounded-xl bg-(--page) px-3 py-2 text-sm">
          <span className="font-semibold">{permTitle(c.permission, t)}:</span> {levelLabel(c.permission, c.from, t)} <span aria-hidden="true">→</span>
          <span className="sr-only"> {t("changesTo")} </span> <strong>{levelLabel(c.permission, c.to, t)}</strong>
        </li>
      ))}
    </ul>
  );
}

export function ClampNote({ clamped }: { clamped: AccessClamp[] }) {
  const t = useT("team");
  if (clamped.length === 0) return null;
  return (
    <div role="note" data-testid="clamped" className="rounded-xl bg-[#FFF1CC] px-3 py-2 text-[13px] text-[#5C3900]">
      <p className="m-0 font-semibold">{t("clamp.title")}</p>
      <ul className="m-0 mt-1 list-disc pl-5">
        {clamped.map((c) => (
          <li key={c.permission}>
            {t(c.reason === "locked" ? "clamp.locked" : "clamp.ceiling", { name: permTitle(c.permission, t), requested: levelLabel(c.permission, c.requested, t), applied: levelLabel(c.permission, c.applied, t) })}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Діалог підтвердження перед записом: результат `dryRun` (зміни ролі й прав, обмеження сервера). Esc і «Назад» - без запису. */
export function ConfirmChangesDialog({
  title,
  userName,
  changes,
  roleChange,
  clamped,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  userName: string;
  changes: AccessChange[];
  roleChange: { from: string; to: string } | null;
  clamped: AccessClamp[];
  confirmLabel: string;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT("team");
  const nothing = changes.length === 0 && !roleChange;
  return (
    <ModalDialog
      title={title}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <PrimaryButton onClick={onConfirm} disabled={busy || nothing}>
            {busy ? t("saving") : confirmLabel}
          </PrimaryButton>
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t("back")}
          </SecondaryButton>
        </>
      }
    >
      <p className="m-0">
        {t.rich("confirm.user", { name: userName, b: (chunks) => <strong>{chunks}</strong> })}
      </p>
      {roleChange ? (
        <p className="m-0 rounded-xl bg-(--page) px-3 py-2" data-testid="role-change">
          {t("confirm.role", { role: roleTitle(roleChange.from, t) })} <span aria-hidden="true">→</span>
          <span className="sr-only"> {t("changesTo")} </span> <strong>{roleTitle(roleChange.to, t)}</strong>. {t("confirm.roleReset")}
        </p>
      ) : null}
      {changes.length > 0 ? <ChangeList changes={changes} testId="confirm-changes" /> : null}
      {nothing ? <p className="m-0 text-(--muted)">{t("confirm.nothing")}</p> : null}
      <ClampNote clamped={clamped} />
      <div aria-live="assertive">{error ? <p role="alert" className="m-0 font-semibold text-[#8A1F1F]">{error}</p> : null}</div>
    </ModalDialog>
  );
}

/** Простий діалог підтвердження дії (вимкнення доступу, скасування запрошення). */
export function ConfirmActionDialog({
  title,
  children,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT("team");
  return (
    <ModalDialog
      title={title}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <PrimaryButton onClick={onConfirm} disabled={busy}>
            {busy ? t("running") : confirmLabel}
          </PrimaryButton>
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t("back")}
          </SecondaryButton>
        </>
      }
    >
      {children}
      <div aria-live="assertive">{error ? <p role="alert" className="m-0 font-semibold text-[#8A1F1F]">{error}</p> : null}</div>
    </ModalDialog>
  );
}
