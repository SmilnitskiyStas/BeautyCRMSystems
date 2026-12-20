"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  useInventoryCategories,
  useInventoryProduct,
  useResetLocationSetting,
  useSaveProduct,
  useSetLocationSetting,
  useSuppliers,
} from "../hooks/use-inventory";
import { useInventoryText } from "../use-i18n-helpers";
import { currencySymbol } from "../service-costs";
import { useServiceMaterialsList } from "../hooks/use-inventory-norms";
import {
  UNIT_IDS,
  numberToField,
  parseOptionalMinStock,
  toProductRequest,
  validateProduct,
  type ProductErrors,
  type ProductFormValues,
} from "../inventory/logic";
import type { InventoryScope, Product, ProductPurpose, StockUnit } from "../inventory/types";
import { CategoryPicker } from "./category-picker";
import { ProductImages } from "./inventory-product-images";
import { ErrorSummary, InputField, RequiredNote, SelectField, quantityInputMode, useFocusInvalid } from "./inventory-parts";
import { CheckRow, ErrorBanner, SuccessBanner } from "./staff-parts";
import { Card, PrimaryButton, SecondaryButton } from "./ui";

const PURPOSES: ProductPurpose[] = ["sale", "salon_use", "both"];

const valuesOf = (p: Product | null): ProductFormValues => ({
  name: p?.name ?? "",
  categoryId: p?.categoryId ?? "",
  unit: p?.unit ?? "pcs",
  barcode: p?.barcode ?? "",
  purpose: p?.purpose ?? "both",
  supplierId: p?.supplier?.id ?? "",
  purchasePrice: numberToField(p?.purchasePrice),
  salePrice: numberToField(p?.salePrice),
  minStock: numberToField(p?.minStock),
  trackExpiry: p?.trackExpiry ?? false,
  isActive: p?.isActive ?? true,
  note: p?.note ?? "",
});

/** Налаштування товару по закладах (мін. залишок закладу, вимкнення), §32.5: `inventory.manage >= own` + заклад у scope. */
function LocationSettings({ product, scope }: { product: Product; scope: InventoryScope }) {
  const inv = useInventoryText();
  const t = inv.t;
  const detail = useInventoryProduct(product.id);
  const save = useSetLocationSetting(product.id);
  const reset = useResetLocationSetting(product.id);
  const [drafts, setDrafts] = useState<Record<string, { minStock: string; isEnabled: boolean }>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const locations = scope.locations;
  if (detail.isPending) return <p role="status" className="text-sm text-(--muted)">{t("form.loadingSettings")}</p>;
  if (detail.isError) return <ErrorBanner>{t("form.settingsLoadError")}</ErrorBanner>;

  const settingOf = (id: string) => detail.data.locationSettings.find((s) => s.locationId === id);
  const draftOf = (id: string) => drafts[id] ?? { minStock: numberToField(settingOf(id)?.minStock), isEnabled: settingOf(id)?.isEnabled ?? true };

  async function saveOne(locationId: string) {
    const d = draftOf(locationId);
    const parsed = parseOptionalMinStock(d.minStock, product.unit, t);
    if (parsed.error) {
      setErrors((e) => ({ ...e, [locationId]: parsed.error! }));
      return;
    }
    setErrors((e) => ({ ...e, [locationId]: "" }));
    setServerError(null);
    try {
      await save.mutateAsync({ locationId, minStock: parsed.value, isEnabled: d.isEnabled });
      setDrafts((cur) => {
        const { [locationId]: _drop, ...rest } = cur;
        void _drop;
        return rest;
      });
      setMessage(t("form.settingSaved"));
    } catch (e) {
      setServerError(inv.error(e));
    }
  }

  async function resetOne(locationId: string) {
    setServerError(null);
    try {
      await reset.mutateAsync(locationId);
      setDrafts((cur) => {
        const { [locationId]: _drop, ...rest } = cur;
        void _drop;
        return rest;
      });
      setMessage(t("form.settingReset"));
    } catch (e) {
      setServerError(inv.error(e));
    }
  }

  return (
    <section aria-label={t("form.perLocationAria")} className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">{t("form.perLocation")}</h3>
      <p className="text-[13px] text-(--muted)">
        {t("form.perLocationHint")}
      </p>
      {locations.map((l) => {
        const d = draftOf(l.id);
        const has = settingOf(l.id) !== undefined;
        return (
          <div key={l.id} role="group" aria-label={t("form.locationGroup", { name: l.name })} className="flex flex-col gap-2 rounded-xl border border-(--line-strong) p-3">
            <p className="text-sm font-semibold">{l.name}</p>
            <InputField
              label={t("form.locationMin", { name: l.name })}
              inputMode={quantityInputMode(product.unit)}
              value={d.minStock}
              suffix={inv.unit(product.unit)}
              disabled={!l.canManage}
              onChange={(v) => setDrafts((cur) => ({ ...cur, [l.id]: { ...draftOf(l.id), minStock: v } }))}
              error={errors[l.id] || undefined}
            />
            <CheckRow
              label={t("form.available")}
              checked={d.isEnabled}
              disabled={!l.canManage}
              onChange={(on) => setDrafts((cur) => ({ ...cur, [l.id]: { ...draftOf(l.id), isEnabled: on } }))}
            />
            {l.canManage ? (
              <div className="flex flex-wrap gap-2">
                <SecondaryButton disabled={save.isPending} onClick={() => void saveOne(l.id)} aria-label={t("form.saveSettingAria", { name: l.name })}>
                  {t("shared.save")}
                </SecondaryButton>
                {has ? (
                  <SecondaryButton disabled={reset.isPending} onClick={() => void resetOne(l.id)} aria-label={t("form.resetAria", { name: l.name })}>
                    {t("form.reset")}
                  </SecondaryButton>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      <div>
        {message ? <SuccessBanner>{message}</SuccessBanner> : null}
        {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
      </div>
    </section>
  );
}

/**
 * Форма товару (§32.5/§32.7). Закупівельна ціна - лише за `inventory.costs = edit` (інакше поле не показується і не
 * надсилається); для штук/упаковок мін. залишок цілий; одиницю не можна змінити, коли товар має рух (`unit_locked`).
 */
export function ProductForm({ product, scope, onClose }: { product: Product | null; scope: InventoryScope; onClose: () => void }) {
  const inv = useInventoryText();
  const t = inv.t;
  const isEdit = product !== null;
  const save = useSaveProduct(product?.id ?? null);
  const categories = useInventoryCategories();
  const suppliers = useSuppliers({ active: "all", take: 200 });
  // Норми матеріалів (§32.16): деактивація товару з нормами дозволена, але у списанні він пропускається - попереджаємо.
  const norms = useServiceMaterialsList(isEdit);
  const usedIn = isEdit ? (norms.data ?? []).filter((m) => [m.network, ...m.locations].some((set) => set?.lines.some((l) => l.product.id === product.id))).map((m) => m.serviceName) : [];
  const [values, setValues] = useState<ProductFormValues>(valuesOf(product));
  const [errors, setErrors] = useState<ProductErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const [attachInvalid, requestInvalid] = useFocusInvalid<HTMLFormElement>();
  const confirmHeading = useRef<HTMLParagraphElement>(null);
  const canEditCosts = scope.costs === "edit";
  const readOnly = isEdit ? !scope.canEditCatalog : false;
  const set = <K extends keyof ProductFormValues>(k: K, v: ProductFormValues[K]) => {
    // Для salon_use роздрібної ціни немає: значення очищується.
    setValues((cur) => ({ ...cur, [k]: v, ...(k === "purpose" && v === "salon_use" ? { salePrice: "" } : {}) }));
    setSaved(null);
    if (k === "isActive") setConfirmingOff(false);
  };
  // Старий текст категорії - лише підказка для перенесення товару в дерево.
  const legacyCategory = !values.categoryId && product?.category ? product.category : null;
  const wasActive = product?.isActive ?? true;
  // Блок підтвердження з'являється на місці кнопки, що мала фокус: переносимо фокус на його текст.
  useEffect(() => {
    if (confirmingOff) confirmHeading.current?.focus();
  }, [confirmingOff]);

  async function doSave() {
    setServerError(null);
    try {
      await save.mutateAsync(toProductRequest(values, { canEditCosts, isEdit }));
      setConfirmingOff(false);
      if (isEdit) setSaved(t("shared.changesSaved"));
      else onClose();
    } catch (e) {
      setConfirmingOff(false);
      setServerError(inv.error(e, t("form.saveError")));
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(null);
    const next = validateProduct(values, { canEditCosts }, t);
    setErrors(next);
    if (Object.keys(next).length > 0) {
      requestInvalid();
      return;
    }
    if (isEdit && wasActive && !values.isActive && !confirmingOff) {
      setConfirmingOff(true);
      return;
    }
    void doSave();
  }

  const formBody = (
    <form ref={attachInvalid} onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label={isEdit ? t("form.productTitle", { name: product.name }) : t("form.newProduct")}>
      <h2 className="text-lg font-semibold">{isEdit ? product.name : t("form.newProduct")}</h2>
      {readOnly ? <p className="text-sm text-(--muted)">{t("form.readOnly")}</p> : null}
      {readOnly ? null : <RequiredNote />}
      <ErrorSummary count={Object.keys(errors).length} />
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField label={t("shared.name")} required maxLength={200} value={values.name} onChange={(v) => set("name", v)} error={errors.name} disabled={readOnly} />
        <CategoryPicker
          label={t("shared.category")}
          categories={categories.data ?? []}
          value={values.categoryId || null}
          onChange={(id) => set("categoryId", id ?? "")}
          fallbackPath={product?.categoryId === values.categoryId ? product?.categoryPath : null}
          disabled={readOnly}
          hint={legacyCategory ? t("form.legacyCategory", { name: legacyCategory }) : undefined}
        />
        <SelectField
          label={t("form.unit")}
          required
          value={values.unit}
          onChange={(v) => set("unit", v as StockUnit)}
          options={UNIT_IDS.map((u) => ({ value: u, label: t("unit.option", { label: t(`unit.${u}.label`), short: inv.unit(u) }) }))}
          disabled={readOnly || (isEdit && product.hasMovements)}
          hint={isEdit && product.hasMovements ? t("form.unitLocked") : t("form.unitHint")}
        />
        <InputField label={t("form.barcode")} maxLength={64} value={values.barcode} onChange={(v) => set("barcode", v)} error={errors.barcode} disabled={readOnly} hint={t("form.barcodeHint")} />
        <SelectField
          label={t("form.purpose")}
          required
          value={values.purpose}
          onChange={(v) => set("purpose", v as ProductPurpose)}
          options={PURPOSES.map((p) => ({ value: p, label: t(`purpose.${p}`) }))}
          disabled={readOnly}
        />
        <SelectField
          label={t("shared.supplier")}
          value={values.supplierId}
          onChange={(v) => set("supplierId", v)}
          placeholder={t("form.notSet")}
          options={suppliers.items.map((s) => ({ value: s.id, label: s.isActive ? s.name : t("form.inactiveSupplier", { name: s.name }) }))}
          disabled={readOnly}
        />
        {values.purpose !== "salon_use" ? (
          <InputField
            label={t("form.salePrice")}
            required
            inputMode="decimal"
            value={values.salePrice}
            onChange={(v) => set("salePrice", v)}
            suffix={currencySymbol(inv.fmt)}
            error={errors.salePrice}
            disabled={readOnly}
            hint={isEdit && product.salePrice === null ? t("form.salePriceMissing") : t("form.perUnit")}
          />
        ) : null}
        {canEditCosts ? (
          <InputField label={t("form.purchasePrice")} inputMode="decimal" value={values.purchasePrice} onChange={(v) => set("purchasePrice", v)} suffix={currencySymbol(inv.fmt)} error={errors.purchasePrice} disabled={readOnly} hint={t("form.perUnit")} />
        ) : null}
        <InputField
          label={t("form.minStock")}
          inputMode={quantityInputMode(values.unit)}
          value={values.minStock}
          onChange={(v) => set("minStock", v)}
          suffix={inv.unit(values.unit)}
          error={errors.minStock}
          disabled={readOnly}
          hint={t("form.minStockHint")}
        />
      </div>
      <InputField label={t("shared.note")} maxLength={500} value={values.note} onChange={(v) => set("note", v)} error={errors.note} disabled={readOnly} />
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-[13px] font-semibold">{t("form.params")}</legend>
        <CheckRow label={t("form.trackExpiry")} hint={t("form.trackExpiryHint")} checked={values.trackExpiry} onChange={(on) => set("trackExpiry", on)} disabled={readOnly} />
        {isEdit ? <CheckRow label={t("form.isActive")} hint={t("form.isActiveHint")} checked={values.isActive} onChange={(on) => set("isActive", on)} disabled={readOnly} /> : null}
      </fieldset>
      {confirmingOff ? (
        <div role="group" aria-labelledby="confirm-off-t" aria-describedby="confirm-off-d" className="flex flex-col gap-3 rounded-xl bg-[#FFF1CC] p-4 text-[#5C3900]">
          <p id="confirm-off-t" ref={confirmHeading} tabIndex={-1} className="text-sm font-semibold outline-none">
            {t("form.deactivateTitle")}
          </p>
          <p id="confirm-off-d" className="text-sm">{t("form.deactivateText")}</p>
          {usedIn.length > 0 ? (
            <p role="note" className="text-sm font-semibold">
              {t("form.usedInNorms", { names: usedIn.join(", ") })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <PrimaryButton disabled={save.isPending} onClick={() => void doSave()}>
              {t("form.yesDeactivate")}
            </PrimaryButton>
            <SecondaryButton onClick={() => set("isActive", true)}>{t("form.keepActive")}</SecondaryButton>
          </div>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
        {saved ? <SuccessBanner>{saved}</SuccessBanner> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {readOnly ? null : (
          <PrimaryButton type="submit" disabled={save.isPending}>
            {save.isPending ? t("shared.saving") : isEdit ? t("shared.save") : t("form.addProduct")}
          </PrimaryButton>
        )}
        <SecondaryButton onClick={onClose}>{isEdit ? t("shared.close") : t("shared.cancel")}</SecondaryButton>
      </div>
    </form>
  );

  return (
    <Card as="div" className="flex flex-col gap-6">
      {formBody}
      {isEdit ? <ProductImages productId={product.id} productName={product.name} canEdit={scope.canEditCatalog} /> : null}
      {isEdit && scope.locations.length > 0 ? <LocationSettings product={product} scope={scope} /> : null}
    </Card>
  );
}
