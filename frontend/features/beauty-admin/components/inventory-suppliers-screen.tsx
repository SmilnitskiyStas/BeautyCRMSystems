"use client";

import { useState, type FormEvent } from "react";
import { useSaveSupplier, useSuppliers } from "../hooks/use-inventory";
import { toSupplierRequest, validateSupplier, type SupplierErrors } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import type { Supplier } from "../inventory/types";
import { InputField, InventoryPage, LoadMore, SelectField } from "./inventory-parts";
import { CheckRow, ErrorBanner, SuccessBanner } from "./staff-parts";
import { Badge, Card, EmptyState, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";

const valuesOf = (s: Supplier | null) => ({
  name: s?.name ?? "",
  contactName: s?.contactName ?? "",
  phone: s?.phone ?? "",
  email: s?.email ?? "",
  note: s?.note ?? "",
  isActive: s?.isActive ?? true,
});

function SupplierForm({ supplier, canEdit, onClose }: { supplier: Supplier | null; canEdit: boolean; onClose: () => void }) {
  const inv = useInventoryText();
  const t = inv.t;
  const save = useSaveSupplier(supplier?.id ?? null);
  const isEdit = supplier !== null;
  const [values, setValues] = useState(valuesOf(supplier));
  const [errors, setErrors] = useState<SupplierErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const set = <K extends keyof typeof values>(k: K, v: (typeof values)[K]) => {
    setValues((cur) => ({ ...cur, [k]: v }));
    setSaved(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = validateSupplier(values, t);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setServerError(null);
    try {
      await save.mutateAsync(toSupplierRequest(values, isEdit));
      if (isEdit) setSaved(t("shared.changesSaved"));
      else onClose();
    } catch (err) {
      setServerError(inv.error(err, t("suppliers.saveError")));
    }
  }

  return (
    <Card as="div">
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4" aria-label={isEdit ? t("suppliers.formTitle", { name: supplier.name }) : t("suppliers.new")}>
        <h2 className="text-lg font-semibold">{isEdit ? supplier.name : t("suppliers.new")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <InputField label={t("shared.name")} required maxLength={200} value={values.name} onChange={(v) => set("name", v)} error={errors.name} disabled={!canEdit} />
          <InputField label={t("suppliers.contact")} maxLength={200} value={values.contactName} onChange={(v) => set("contactName", v)} error={errors.contactName} disabled={!canEdit} />
          <InputField label={t("suppliers.phone")} type="tel" inputMode="tel" maxLength={32} value={values.phone} onChange={(v) => set("phone", v)} error={errors.phone} disabled={!canEdit} />
          <InputField label={t("suppliers.email")} type="email" inputMode="email" maxLength={320} value={values.email} onChange={(v) => set("email", v)} error={errors.email} disabled={!canEdit} />
        </div>
        <InputField label={t("shared.note")} maxLength={500} value={values.note} onChange={(v) => set("note", v)} error={errors.note} disabled={!canEdit} />
        {isEdit ? <CheckRow label={t("suppliers.isActive")} hint={t("suppliers.isActiveHint")} checked={values.isActive} onChange={(on) => set("isActive", on)} disabled={!canEdit} /> : null}
        <div className="flex flex-col gap-2">
          {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
          {saved ? <SuccessBanner>{saved}</SuccessBanner> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <PrimaryButton type="submit" disabled={save.isPending}>
              {save.isPending ? t("shared.saving") : isEdit ? t("shared.save") : t("suppliers.add")}
            </PrimaryButton>
          ) : null}
          <SecondaryButton onClick={onClose}>{isEdit ? t("shared.close") : t("shared.cancel")}</SecondaryButton>
        </div>
      </form>
    </Card>
  );
}

/** `/beauty/inventory/suppliers`: перегляд для `inventory.manage >= own`, зміна - `canEditCatalog`. Контакти не логуються й не показуються без права. */
export function InventorySuppliersScreen() {
  const { t } = useInventoryText();
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<"true" | "false" | "all">("true");
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const q = useSuppliers({ ...(search.trim() ? { search: search.trim() } : {}), active, take: 50 });

  return (
    <InventoryPage
      title={t("section.suppliers")}
      subtitle={t("suppliers.subtitle")}
      requireManage
      actions={(scope) => (scope.canEditCatalog && editing === null ? <PrimaryButton onClick={() => setEditing("new")}>{t("suppliers.add")}</PrimaryButton> : null)}
    >
      {(scope) => (
        <>
          {editing ? (
            <SupplierForm key={editing === "new" ? "new" : editing.id} supplier={editing === "new" ? null : editing} canEdit={scope.canEditCatalog} onClose={() => setEditing(null)} />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <InputField label={t("suppliers.search")} value={search} onChange={setSearch} />
            <SelectField
              label={t("shared.status")}
              value={active}
              onChange={(v) => setActive(v as typeof active)}
              options={[
                { value: "true", label: t("shared.active") },
                { value: "false", label: t("shared.inactivePlural") },
                { value: "all", label: t("shared.all") },
              ]}
            />
          </div>
          <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
            {q.items.length === 0 ? (
              <Card>
                <EmptyState>{t("suppliers.empty")}</EmptyState>
              </Card>
            ) : (
              <Card>
                <Table caption={t("section.suppliers")} headers={[t("shared.name"), t("suppliers.contact"), t("suppliers.phone"), t("suppliers.email"), t("suppliers.products"), t("shared.status"), t("shared.actions")]} minWidth={820}>
                  {q.items.map((s) => (
                    <tr key={s.id} className="border-t border-(--line)">
                      <th scope="row" className={`${TD} text-left font-semibold`}>
                        {s.name}
                      </th>
                      <td className={TD}>{s.contactName ?? "—"}</td>
                      <td className={TD}>{s.phone ?? "—"}</td>
                      <td className={TD}>{s.email ?? "—"}</td>
                      <td className={TD}>{s.productCount}</td>
                      <td className={TD}>{s.isActive ? <Badge tone="ok">{t("shared.activeOne")}</Badge> : <Badge tone="neutral">{t("shared.inactiveOne")}</Badge>}</td>
                      <td className={TD}>
                        <SecondaryButton onClick={() => setEditing(s)} aria-label={scope.canEditCatalog ? t("suppliers.editAria", { name: s.name }) : t("suppliers.openAria", { name: s.name })}>
                          {scope.canEditCatalog ? t("shared.edit") : t("shared.open")}
                        </SecondaryButton>
                      </td>
                    </tr>
                  ))}
                </Table>
                <div className="mt-3">
                  <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={q.items.length} />
                </div>
              </Card>
            )}
          </QueryState>
        </>
      )}
    </InventoryPage>
  );
}
