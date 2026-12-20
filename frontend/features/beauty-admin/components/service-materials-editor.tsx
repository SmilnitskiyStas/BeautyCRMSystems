"use client";

import { useId, useState } from "react";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canEditInventoryNorms, canViewInventory } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { useInventoryText } from "../use-i18n-helpers";
import { useInventoryProducts } from "../hooks/use-inventory";
import { useDeleteServiceMaterials, useServiceMaterials, useSetServiceMaterials } from "../hooks/use-inventory-norms";
import { useLocations } from "../hooks/use-beauty-admin";
import { canBeNorm, numberToField, validateMaterialDraft, type MaterialDraftLine } from "../inventory/logic";
import type { MaterialSet, ProductRef } from "../inventory/types";
import { AiConfirmDialog } from "./ai-confirm-dialog";
import { ErrorSummary, InputField, SelectField, quantityInputMode, useFocusInvalid } from "./inventory-parts";
import { Badge, Card, FIELD_LABEL, FIELD_INPUT, PrimaryButton, QueryState, SecondaryButton } from "./ui";

const toDraft = (set: MaterialSet | null | undefined): MaterialDraftLine[] => (set?.lines ?? []).map((l) => ({ productId: l.product.id, quantity: numberToField(l.quantity) }));

/** Читання: перелік матеріалів набору (без полів вводу). */
function ReadOnlySet({ title, set, emptyText }: { title: string; set: MaterialSet | null; emptyText: string }) {
  const t = useT("services");
  const fmt = useFormat();
  const inv = useInventoryText();
  return (
    <section aria-label={title} data-testid="materials-scope" className="flex flex-col gap-2 rounded-xl border border-(--line) p-3.5">
      <h4 className="text-[15px] font-semibold">{title}</h4>
      {set === null ? (
        <p className="m-0 text-sm text-(--muted)">{emptyText}</p>
      ) : set.lines.length === 0 ? (
        <p className="m-0 text-sm text-(--muted)">{t("norm.emptyHint")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {set.lines.map((l) => (
            <li key={l.product.id}>
              {l.product.name}: {inv.quantity(l.quantity, l.product.unit)}
              {!l.product.isActive ? <Badge tone="neutral" className="ml-2">{t("norm.inactive")}</Badge> : null}
            </li>
          ))}
        </ul>
      )}
      {set?.updatedBy ? <p className="m-0 text-xs text-(--muted)">{t("updatedBy", { name: set.updatedBy.name, date: fmt.dateTime(set.updatedAt) })}</p> : null}
    </section>
  );
}

interface SetFormProps {
  serviceId: string;
  locationId: string | null;
  title: string;
  initial: MaterialSet | null;
  eligible: ProductRef[];
  onSaved?: () => void;
}

/** Одна область (мережа або заклад): рядки «товар + кількість», збереження повною заміною, видалення з підтвердженням. */
function SetForm({ serviceId, locationId, title, initial, eligible, onSaved }: SetFormProps) {
  const uid = useId();
  const t = useT("services");
  const common = useT("common");
  const fmt = useFormat();
  const inv = useInventoryText();
  const save = useSetServiceMaterials(serviceId);
  const remove = useDeleteServiceMaterials(serviceId);
  const [draft, setDraft] = useState<MaterialDraftLine[]>(() => toDraft(initial));
  const initialKey = initial ? `${initial.updatedAt}|${initial.lines.map((l) => `${l.product.id}:${l.quantity}`).join(",")}` : "none";
  const [seenKey, setSeenKey] = useState(initialKey);
  if (seenKey !== initialKey) {
    setSeenKey(initialKey);
    setDraft(toDraft(initial));
  }
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [attachInvalid, requestInvalid] = useFocusInvalid<HTMLFormElement>();

  const allowEmpty = locationId !== null;
  // Товар, що вже в наборі, лишається в списку, навіть якщо став неактивним/«для продажу» (інакше рядок не відобразити).
  const byId = new Map<string, ProductRef>(eligible.map((p) => [p.id, p]));
  for (const l of initial?.lines ?? []) if (!byId.has(l.product.id)) byId.set(l.product.id, l.product);
  const usedIds = new Set(draft.map((d) => d.productId));
  const errCount = Object.keys(lineErrors).length + (formError ? 1 : 0);

  const change = (next: MaterialDraftLine[]) => {
    setDraft(next);
    setSaved(false);
    setFormError(null);
    setLineErrors({});
  };

  function submit() {
    const r = validateMaterialDraft(draft, byId, allowEmpty, inv.t);
    setLineErrors(r.errors.lines);
    setFormError(r.errors.form ?? null);
    if (!r.lines) {
      requestInvalid();
      return;
    }
    save.mutate(
      { locationId, lines: r.lines },
      {
        onSuccess: () => {
          setSaved(true);
          onSaved?.();
        },
        onError: (e) => {
          const line = e instanceof BeautyApiError ? e.body?.line : undefined;
          if (typeof line === "number" && Number.isInteger(line) && line >= 0 && line < draft.length) setLineErrors({ [line]: inv.error(e) });
          else setFormError(inv.error(e, t("norm.saveError")));
          requestInvalid();
        },
      },
    );
  }

  return (
    <form
      ref={attachInvalid}
      aria-label={title}
      data-testid="materials-scope"
      className="flex flex-col gap-3 rounded-xl border border-(--line) p-3.5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h4 className="text-[15px] font-semibold">{title}</h4>
      <ErrorSummary count={errCount} />
      {draft.length === 0 ? <p className="m-0 text-sm text-(--muted)">{allowEmpty ? t("norm.emptyHint") : t("norm.noneYet")}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {draft.map((d, i) => {
          const p = byId.get(d.productId);
          const e = lineErrors[i];
          return (
            <li key={i} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,180px)_auto]">
              <SelectField
                label={t("norm.material", { n: i + 1 })}
                value={d.productId}
                placeholder={t("norm.pickProduct")}
                onChange={(v) => change(draft.map((x, j) => (j === i ? { ...x, productId: v } : x)))}
                options={[...byId.values()]
                  .filter((x) => x.id === d.productId || !usedIds.has(x.id))
                  .map((x) => ({ value: x.id, label: `${x.name} (${inv.unit(x.unit)})`, disabled: !canBeNorm(x) && x.id !== d.productId }))}
                {...(e && !p ? { error: e } : {})}
              />
              <InputField
                label={t("norm.quantity", { n: i + 1, unit: p ? `, ${inv.unit(p.unit)}` : "" })}
                inputMode={quantityInputMode(p?.unit)}
                value={d.quantity}
                suffix={p ? inv.unit(p.unit) : undefined}
                onChange={(v) => change(draft.map((x, j) => (j === i ? { ...x, quantity: v } : x)))}
                {...(e && p ? { error: e } : {})}
              />
              <div className="sm:pt-7">
                <SecondaryButton onClick={() => change(draft.filter((_, j) => j !== i))} aria-label={t("norm.removeAria", { n: i + 1, name: p ? `: ${p.name}` : "" })}>
                  {t("norm.remove")}
                </SecondaryButton>
              </div>
              {p && !p.isActive ? (
                <p role="note" className="m-0 text-[13px] text-[#5C3900] sm:col-span-3">
                  {t("norm.productInactive")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div>
        <SecondaryButton onClick={() => change([...draft, { productId: "", quantity: "" }])} disabled={draft.length >= 50}>
          {t("norm.add")}
        </SecondaryButton>
      </div>
      {formError ? (
        <p id={`${uid}-form-e`} role="alert" className="m-0 rounded-xl bg-[#FBE4E4] px-3 py-2 text-sm text-[#8A1F1F]">
          {formError}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="m-0 rounded-xl bg-[#DDF3E6] px-3 py-2 text-sm text-[#145A32]">
          {t("norm.saved")}
        </p>
      ) : null}
      {initial?.updatedBy ? <p className="m-0 text-xs text-(--muted)">{t("updatedBy", { name: initial.updatedBy.name, date: fmt.dateTime(initial.updatedAt) })}</p> : null}
      {confirming ? (
        <AiConfirmDialog
          title={locationId === null ? t("norm.deleteNetwork") : t("norm.deleteLocation")}
          confirmLabel={common("actions.delete")}
          danger
          busy={remove.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            remove.mutate(locationId, {
              onSuccess: () => setConfirming(false),
              onError: (e) => {
                setConfirming(false);
                setFormError(inv.error(e, t("deleteError")));
              },
            })
          }
        >
          <p>
            {locationId === null ? t("norm.deleteNetworkText") : t("norm.deleteLocationText")} {t("norm.pastUnchanged")}
          </p>
        </AiConfirmDialog>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" disabled={save.isPending}>
          {save.isPending ? t("saving") : t("norm.save")}
        </PrimaryButton>
        {initial && !confirming ? (
          <SecondaryButton onClick={() => setConfirming(true)} aria-label={t("deleteAria", { title })}>
            {common("actions.delete")}
          </SecondaryButton>
        ) : null}
      </div>
    </form>
  );
}

function AddOverride({ serviceId, taken, eligible }: { serviceId: string; taken: Set<string>; eligible: ProductRef[] }) {
  const t = useT("services");
  const common = useT("common");
  const locations = useLocations();
  const [adding, setAdding] = useState(false);
  const [locationId, setLocationId] = useState("");
  const selectId = useId();
  const free = (locations.data ?? []).filter((l) => !taken.has(l.id));
  const chosen = free.find((l) => l.id === locationId);
  const reset = () => {
    setAdding(false);
    setLocationId("");
  };
  if (!adding) {
    return (
      <div>
        <SecondaryButton disabled={free.length === 0} onClick={() => setAdding(true)}>
          {t("norm.addLocation")}
        </SecondaryButton>
        {free.length === 0 && locations.isSuccess ? <p className="mt-1 text-xs text-(--muted)">{t("norm.allTaken")}</p> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={selectId} className={FIELD_LABEL}>
          {t("location")}
        </label>
        <select id={selectId} value={locationId} onChange={(e) => setLocationId(e.target.value)} className={FIELD_INPUT}>
          <option value="">{t("locationPick")}</option>
          {free.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      {chosen ? <SetForm key={chosen.id} serviceId={serviceId} locationId={chosen.id} title={t("locationTitle", { name: chosen.name })} initial={null} eligible={eligible} onSaved={reset} /> : null}
      <div>
        <SecondaryButton onClick={reset}>{common("actions.cancel")}</SecondaryButton>
      </div>
    </div>
  );
}

/**
 * Розділ «Норми матеріалів» картки послуги (§32.16). Перегляд - `inventory.view`, редагування - `inventory.manage = all` (+ owner/admin на сервері).
 * Набір закладу ЗАМІНЮЄ мережевий повністю; порожній набір закладу = нічого не списується. У нормі лише товари `salon_use|both`.
 */
export function ServiceMaterialsEditor({ serviceId, serviceName, onClose }: { serviceId: string; serviceName: string; onClose: () => void }) {
  const t = useT("services");
  const common = useT("common");
  const inv = useInventoryText();
  const { user } = useAuth();
  const canView = canViewInventory(user);
  const canEdit = canEditInventoryNorms(user);
  const q = useServiceMaterials(serviceId, canView);
  const productsQ = useInventoryProducts({ active: "true", take: 200 }, canView && canEdit);
  const eligible: ProductRef[] = productsQ.items
    .map((p): ProductRef => ({ id: p.id, name: p.name, unit: p.unit, purpose: p.purpose, category: p.category, barcode: p.barcode, isActive: p.isActive }))
    .filter(canBeNorm);
  const d = q.data;
  const disabled = q.error instanceof BeautyApiError && q.error.code === "module_disabled";

  return (
    <Card as="div" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-semibold break-words">{t("norm.title", { name: serviceName })}</h2>
        <SecondaryButton onClick={onClose}>{common("actions.close")}</SecondaryButton>
      </div>
      <p className="m-0 rounded-xl bg-(--page) px-3.5 py-2.5 text-sm">
        {t("norm.intro", { hint: t("norm.emptyHint") })}
      </p>
      {!canView ? (
        <p role="note" className="m-0 text-sm">
          {t("norm.noAccess")}
        </p>
      ) : disabled ? (
        <p role="alert" className="m-0 text-sm">
          {inv.error(q.error)}
        </p>
      ) : (
        <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
          {d ? (
            <>
              {!canEdit ? <p role="note" className="m-0 text-sm text-(--muted)">{t("norm.readOnly")}</p> : null}
              {canEdit ? (
                <SetForm key="network" serviceId={serviceId} locationId={null} title={t("network")} initial={d.network} eligible={eligible} />
              ) : (
                <ReadOnlySet title={t("network")} set={d.network} emptyText={t("norm.noNetwork")} />
              )}
              <section className="flex flex-col gap-3" aria-label={t("norm.locationNorms")}>
                <h3 className="text-[15px] font-semibold">{t("perLocation")}</h3>
                {d.locations.length === 0 ? <p className="m-0 text-sm text-(--muted)">{t("norm.useNetwork")}</p> : null}
                {d.locations.map((l) =>
                  canEdit ? (
                    <SetForm key={l.locationId} serviceId={serviceId} locationId={l.locationId} title={t("locationTitle", { name: l.locationName })} initial={l} eligible={eligible} />
                  ) : (
                    <ReadOnlySet key={l.locationId} title={t("locationTitle", { name: l.locationName })} set={l} emptyText="" />
                  ),
                )}
                {canEdit ? <AddOverride serviceId={serviceId} taken={new Set(d.locations.map((l) => l.locationId!))} eligible={eligible} /> : null}
              </section>
            </>
          ) : null}
        </QueryState>
      )}
    </Card>
  );
}
