"use client";

import { useId, useState, type FormEvent } from "react";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useCategoryMutations, useInventoryCategories } from "../hooks/use-inventory";
import { MAX_CATEGORY_DEPTH, buildTree, moveTargets, type CategoryNode } from "../inventory/categories";
import { useInventoryText } from "../use-i18n-helpers";
import type { Category } from "../inventory/types";
import { InputField, InventoryPage, SelectField } from "./inventory-parts";
import { ModalDialog } from "./modal-dialog";
import { ErrorBanner, SuccessBanner } from "./staff-parts";
import { Badge, Card, EmptyState, PrimaryButton, QueryState, SecondaryButton } from "./ui";

type Dialog =
  | { kind: "add"; parent: CategoryNode | null }
  | { kind: "rename"; node: CategoryNode }
  | { kind: "move"; node: CategoryNode }
  | { kind: "delete"; node: CategoryNode };

const ROOT = "__root__";

/** Додавання кореневої категорії / підкатегорії та перейменування: одне поле «Назва». */
function NameDialog({ title, initial, submitLabel, busy, error, onSubmit, onClose }: { title: string; initial: string; submitLabel: string; busy: boolean; error: string | null; onSubmit: (name: string) => void; onClose: () => void }) {
  const { t } = useInventoryText();
  const formId = useId();
  const [name, setName] = useState(initial);
  const [local, setLocal] = useState<string | undefined>();
  function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 1 || n.length > 100) {
      setLocal(t("categories.nameLength"));
      return;
    }
    setLocal(undefined);
    onSubmit(n);
  }
  return (
    <ModalDialog
      title={title}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <PrimaryButton type="submit" form={formId} disabled={busy}>
            {busy ? t("shared.saving") : submitLabel}
          </PrimaryButton>
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t("shared.cancel")}
          </SecondaryButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3">
        <InputField label={t("shared.name")} required maxLength={100} value={name} onChange={setName} error={local} />
        {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      </form>
    </ModalDialog>
  );
}

function MoveDialog({ node, flat, busy, error, onSubmit, onClose }: { node: CategoryNode; flat: readonly Category[]; busy: boolean; error: string | null; onSubmit: (parentId: string | null) => void; onClose: () => void }) {
  const { t } = useInventoryText();
  const formId = useId();
  const [target, setTarget] = useState("");
  const [local, setLocal] = useState<string | undefined>();
  // Лише коректні батьки: без самого вузла й нащадків, з урахуванням глибини піддерева; не поточний батько.
  const targets = moveTargets(flat, node.id).filter((c) => c.id !== node.parentId);
  const options = [...(node.parentId !== null ? [{ value: ROOT, label: t("categories.toRoot") }] : []), ...targets.map((c) => ({ value: c.id, label: c.path }))];
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!target) {
      setLocal(t("categories.pickParent"));
      return;
    }
    setLocal(undefined);
    onSubmit(target === ROOT ? null : target);
  }
  return (
    <ModalDialog
      title={t("categories.moveTitle", { name: node.name })}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <PrimaryButton type="submit" form={formId} disabled={busy || options.length === 0}>
            {busy ? t("categories.moving") : t("categories.move")}
          </PrimaryButton>
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t("shared.cancel")}
          </SecondaryButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3">
        {options.length === 0 ? (
          <p>{t("categories.nowhere", { max: MAX_CATEGORY_DEPTH })}</p>
        ) : (
          <SelectField label={t("categories.newParent")} value={target} onChange={setTarget} placeholder={t("categories.pick")} options={options} error={local} hint={t("categories.moveHint", { max: MAX_CATEGORY_DEPTH })} />
        )}
        {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      </form>
    </ModalDialog>
  );
}

function DeleteDialog({ node, busy, error, notEmpty, onDelete, onArchive, onClose }: { node: CategoryNode; busy: boolean; error: string | null; notEmpty: boolean; onDelete: () => void; onArchive: () => void; onClose: () => void }) {
  const { t } = useInventoryText();
  return (
    <ModalDialog
      title={t("categories.deleteTitle", { name: node.name })}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <PrimaryButton onClick={onDelete} disabled={busy}>
            {busy ? t("categories.deleting") : t("shared.delete")}
          </PrimaryButton>
          {notEmpty && !node.isArchived ? (
            <SecondaryButton onClick={onArchive} disabled={busy}>
              {t("categories.archive")}
            </SecondaryButton>
          ) : null}
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t("shared.cancel")}
          </SecondaryButton>
        </>
      }
    >
      <p>{t("categories.deleteText")}</p>
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {notEmpty ? <p>{t("categories.notEmptyText")}</p> : null}
    </ModalDialog>
  );
}

function NodeItem({ node, canEdit, onAdd, onRename, onMove, onToggleArchive, onDelete }: { node: CategoryNode; canEdit: boolean; onAdd: (n: CategoryNode) => void; onRename: (n: CategoryNode) => void; onMove: (n: CategoryNode) => void; onToggleArchive: (n: CategoryNode) => void; onDelete: (n: CategoryNode) => void }) {
  const { t } = useInventoryText();
  const noteId = useId();
  const lastLevel = node.depth >= MAX_CATEGORY_DEPTH;
  const addBlocked = lastLevel || node.isArchived;
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-(--line) px-3 py-2">
        <span className={`min-w-0 flex-1 basis-40 text-sm font-semibold break-words ${node.isArchived ? "text-(--muted)" : ""}`}>{node.name}</span>
        <span className="flex flex-wrap gap-2">
          {node.isArchived ? <Badge tone="neutral">{t("categories.archived")}</Badge> : null}
          <Badge tone="neutral">{t("categories.productCount", { count: node.productCount })}</Badge>
          <Badge tone="neutral">{t("categories.childCount", { count: node.childCount })}</Badge>
        </span>
        {canEdit ? (
          <span className="flex flex-wrap gap-2">
            <SecondaryButton onClick={() => onAdd(node)} disabled={addBlocked} aria-describedby={addBlocked ? noteId : undefined} aria-label={t("categories.addChildAria", { name: node.name })}>
              {t("categories.addChild")}
            </SecondaryButton>
            <SecondaryButton onClick={() => onRename(node)} aria-label={t("categories.renameAria", { name: node.name })}>
              {t("categories.rename")}
            </SecondaryButton>
            <SecondaryButton onClick={() => onMove(node)} aria-label={t("categories.moveAria", { name: node.name })}>
              {t("categories.move")}
            </SecondaryButton>
            <SecondaryButton onClick={() => onToggleArchive(node)} aria-label={t(node.isArchived ? "categories.unarchiveAria" : "categories.archiveAria", { name: node.name })}>
              {node.isArchived ? t("categories.unarchive") : t("categories.archive")}
            </SecondaryButton>
            <SecondaryButton onClick={() => onDelete(node)} aria-label={t("categories.deleteAria", { name: node.name })}>
              {t("shared.delete")}
            </SecondaryButton>
          </span>
        ) : null}
        {canEdit && addBlocked ? (
          <span id={noteId} className="basis-full text-[13px] text-(--muted)">
            {lastLevel ? t("categories.lastLevel", { max: MAX_CATEGORY_DEPTH }) : t("categories.isArchived")}
          </span>
        ) : null}
      </div>
      {node.children.length > 0 ? (
        <ul className="m-0 ml-4 flex list-none flex-col gap-1 border-l border-(--line) p-0 pl-3 sm:ml-6">
          {node.children.map((c) => (
            <NodeItem key={c.id} node={c} canEdit={canEdit} onAdd={onAdd} onRename={onRename} onMove={onMove} onToggleArchive={onToggleArchive} onDelete={onDelete} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** `/beauty/inventory/categories`: дерево категорій товарів (до 3 рівнів). Зміни - лише за `canEditCatalog` (`inventory.manage`), інакше перегляд. */
export function InventoryCategoriesScreen() {
  const inv = useInventoryText();
  const t = inv.t;
  const q = useInventoryCategories();
  const m = useCategoryMutations();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notEmpty, setNotEmpty] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flat = q.data ?? [];
  const tree = buildTree(flat);

  function open(d: Dialog) {
    setDialogError(null);
    setNotEmpty(false);
    setMessage(null);
    setError(null);
    setDialog(d);
  }
  function done(text: string) {
    setDialog(null);
    setMessage(text);
  }
  async function run(fn: () => Promise<unknown>, okText: string, inDialog: boolean) {
    setDialogError(null);
    try {
      await fn();
      done(okText);
    } catch (e) {
      if (e instanceof BeautyApiError && e.code === "category_not_empty") setNotEmpty(true);
      const text = inv.error(e);
      if (inDialog) setDialogError(text);
      else setError(text);
    }
  }
  async function toggleArchive(n: CategoryNode) {
    setMessage(null);
    setError(null);
    await run(() => (n.isArchived ? m.unarchive.mutateAsync(n.id) : m.archive.mutateAsync(n.id)), t(n.isArchived ? "categories.unarchivedDone" : "categories.archivedDone", { name: n.name }), false);
  }

  return (
    <InventoryPage
      title={t("section.categories")}
      subtitle={t("categories.subtitle")}
      actions={(scope) => (scope.canEditCatalog ? <PrimaryButton onClick={() => open({ kind: "add", parent: null })}>{t("categories.addCategory")}</PrimaryButton> : null)}
    >
      {(scope) => (
        <>
          {message ? <SuccessBanner>{message}</SuccessBanner> : null}
          {error ? <ErrorBanner>{error}</ErrorBanner> : null}
          <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
            <Card>
              {tree.length === 0 ? (
                <EmptyState>{scope.canEditCatalog ? t("categories.emptyEdit") : t("categories.empty")}</EmptyState>
              ) : (
                <ul aria-label={t("categories.tree")} className="m-0 flex list-none flex-col gap-1 p-0">
                  {tree.map((n) => (
                    <NodeItem
                      key={n.id}
                      node={n}
                      canEdit={scope.canEditCatalog}
                      onAdd={(x) => open({ kind: "add", parent: x })}
                      onRename={(x) => open({ kind: "rename", node: x })}
                      onMove={(x) => open({ kind: "move", node: x })}
                      onToggleArchive={(x) => void toggleArchive(x)}
                      onDelete={(x) => open({ kind: "delete", node: x })}
                    />
                  ))}
                </ul>
              )}
            </Card>
          </QueryState>
          {dialog?.kind === "add" ? (
            <NameDialog
              title={dialog.parent ? t("categories.newChildTitle", { name: dialog.parent.name }) : t("categories.newTitle")}
              initial=""
              submitLabel={t("shared.add")}
              busy={m.create.isPending}
              error={dialogError}
              onClose={() => setDialog(null)}
              onSubmit={(name) => void run(() => m.create.mutateAsync({ name, parentId: dialog.parent?.id ?? null }), t("categories.added", { name }), true)}
            />
          ) : null}
          {dialog?.kind === "rename" ? (
            <NameDialog
              title={t("categories.renameAria", { name: dialog.node.name })}
              initial={dialog.node.name}
              submitLabel={t("shared.save")}
              busy={m.rename.isPending}
              error={dialogError}
              onClose={() => setDialog(null)}
              onSubmit={(name) => void run(() => m.rename.mutateAsync({ id: dialog.node.id, name }), t("categories.renamed"), true)}
            />
          ) : null}
          {dialog?.kind === "move" ? (
            <MoveDialog
              node={dialog.node}
              flat={flat}
              busy={m.move.isPending}
              error={dialogError}
              onClose={() => setDialog(null)}
              onSubmit={(parentId) => void run(() => m.move.mutateAsync({ id: dialog.node.id, parentId }), t("categories.moved", { name: dialog.node.name }), true)}
            />
          ) : null}
          {dialog?.kind === "delete" ? (
            <DeleteDialog
              node={dialog.node}
              busy={m.remove.isPending || m.archive.isPending}
              error={dialogError}
              notEmpty={notEmpty}
              onClose={() => setDialog(null)}
              onDelete={() => void run(() => m.remove.mutateAsync(dialog.node.id), t("categories.deleted", { name: dialog.node.name }), true)}
              onArchive={() => void run(() => m.archive.mutateAsync(dialog.node.id), t("categories.archivedDone", { name: dialog.node.name }), true)}
            />
          ) : null}
        </>
      )}
    </InventoryPage>
  );
}
