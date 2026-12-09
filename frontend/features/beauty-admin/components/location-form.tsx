"use client";

import { useId, useState, type FormEvent } from "react";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useLocale, useT, type Currency } from "@/lib/i18n";
import { CURRENCIES } from "@/lib/i18n/config";
import { useCreateLocation, useManagedLocations, useUpdateLocation } from "../hooks/use-beauty-admin";
import { coordinateText, NEW_LOCATION_DEFAULTS, parseCoordinates, timeZoneOptions, validateLocation, type LocationErrors } from "../locations-logic";
import type { BeautyLocation, LocationInput } from "../types";
import { CheckRow, ErrorBanner, SuccessBanner, TextField, ERROR_TEXT } from "./staff-parts";
import { Card, FIELD_INPUT, FIELD_LABEL, PrimaryButton, SecondaryButton } from "./ui";


const inputOf = (l: BeautyLocation, isActive = l.isActive !== false): LocationInput => ({
  name: l.name,
  address: l.address ?? "",
  phone: l.phone ?? "",
  timezone: l.timezone,
  currency: l.currency,
  isActive,
  isDiscoverable: l.isDiscoverable === true,
});

/** Поле часової зони: пошук по IANA-зонах через datalist (друк `Kyiv` -> `Europe/Kyiv`). */
function TimeZoneField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const t = useT("locations");
  const id = useId();
  const listId = `${id}-list`;
  const describedBy = [`${id}-hint`, error ? `${id}-err` : ""].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={FIELD_LABEL}>
        {t("fields.timezone")}<span aria-hidden="true"> *</span>
      </label>
      <input
        id={id}
        type="text"
        list={listId}
        required
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${FIELD_INPUT} aria-[invalid=true]:border-[#8A1F1F]`}
      />
      <datalist id={listId}>
        {timeZoneOptions().map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
      <p id={`${id}-hint`} className="text-[13px] text-(--muted)">
        {t("form.timezoneHint")}
      </p>
      {error ? (
        <p id={`${id}-err`} className={ERROR_TEXT}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Форма закладу. Створення (§18.3) - мінімальна: назва, адреса, часова зона; редагування (сторінка закладу) -
 * ще телефон і активність. Деактивація потребує підтвердження (слоти й онлайн-запис зникнуть).
 */
export function LocationForm({
  location,
  onClose,
  onCreated,
}: {
  location: BeautyLocation | null;
  onClose?: () => void;
  onCreated?: (created: BeautyLocation) => void;
}) {
  const t = useT("locations");
  const tc = useT("common");
  const errorText = useErrorText();
  const create = useCreateLocation();
  const update = useUpdateLocation(location?.id ?? "");
  const isEdit = location !== null;
  const wasActive = location ? location.isActive !== false : true;
  const locale = useLocale();
  const network = useManagedLocations(!isEdit).data;
  const currencyId = useId();
  const [values, setValues] = useState<LocationInput>(
    location ? inputOf(location) : { name: "", address: "", phone: "", timezone: NEW_LOCATION_DEFAULTS[locale].timezone, isActive: true, isDiscoverable: false },
  );
  // Поки користувач не обрав валюту нового закладу: валюта мережі, а без закладів - за мовою.
  const currency = values.currency ?? network?.[0]?.currency ?? NEW_LOCATION_DEFAULTS[locale].currency;
  const coordsHintId = useId();
  const discoverHintId = useId();
  const discoverErrId = useId();
  const [lat, setLat] = useState(coordinateText(location?.latitude));
  const [lon, setLon] = useState(coordinateText(location?.longitude));
  const [errors, setErrors] = useState<LocationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const set = <K extends keyof LocationInput>(k: K, v: LocationInput[K]) => {
    setValues((cur) => ({ ...cur, [k]: v }));
    setSaved(null);
    if (k === "isActive") setConfirmingOff(false);
  };
  const liveCoords = parseCoordinates(lat, lon, t);
  const noCoordsWarning = values.isDiscoverable === true && lat.trim() === "" && lon.trim() === "" && liveCoords.latitude === null;
  const pending = create.isPending || update.isPending;

  async function save() {
    setServerError(null);
    const coords = parseCoordinates(lat, lon, t);
    // Редагування завжди шле пару (порожня = очистити); створення - лише якщо задано.
    const hasCoords = coords.latitude !== null && coords.longitude !== null;
    const base: LocationInput = { ...values, currency };
    const payload: LocationInput = location || hasCoords ? { ...base, latitude: coords.latitude, longitude: coords.longitude } : base;
    try {
      if (location) {
        await update.mutateAsync(payload);
        setSaved(t("profileSaved"));
        setConfirmingOff(false);
      } else {
        const created = await create.mutateAsync(payload);
        onCreated?.(created);
        onClose?.();
      }
    } catch (err) {
      setConfirmingOff(false);
      setServerError(errorText.error(err, t("form.saveFailed")));
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(null);
    const coords = parseCoordinates(lat, lon, t);
    const next: LocationErrors = { ...validateLocation(values, t), ...coords.errors };
    if (values.isDiscoverable && (coords.latitude === null || coords.longitude === null) && !coords.errors.latitude && !coords.errors.longitude) {
      next.isDiscoverable = t("form.noCoords");
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (isEdit && wasActive && !values.isActive && !confirmingOff) {
      setConfirmingOff(true);
      return;
    }
    void save();
  }

  const body = (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label={isEdit ? t("form.editLabel") : t("form.newTitle")}>
      {isEdit ? null : <h2 className="text-lg font-semibold">{t("form.newTitle")}</h2>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t("fields.name")} required autoComplete="off" maxLength={100} value={values.name} onChange={(v) => set("name", v)} error={errors.name} />
        {isEdit ? (
          <TextField label={t("fields.phone")} type="tel" autoComplete="off" value={values.phone} onChange={(v) => set("phone", v)} error={errors.phone} hint={t("form.optional")} />
        ) : null}
        <TextField label={t("fields.address")} autoComplete="off" maxLength={200} value={values.address} onChange={(v) => set("address", v)} error={errors.address} hint={t("form.optional")} />
        <TimeZoneField value={values.timezone} onChange={(v) => set("timezone", v)} error={errors.timezone} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={currencyId} className={FIELD_LABEL}>
            {t("fields.currency")}
          </label>
          <select id={currencyId} value={currency} onChange={(e) => set("currency", e.target.value as Currency)} className={FIELD_INPUT}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {t(`currency.${c}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset aria-describedby={coordsHintId} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-[13px] font-semibold">{t("form.coordsLegend")}</legend>
        <p id={coordsHintId}className="text-[13px] text-(--muted)">
          {t("form.coordsHint")}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("form.latitude")}
            inputMode="decimal"
            autoComplete="off"
            value={lat}
            onChange={(v) => {
              setLat(v);
              setSaved(null);
            }}
            error={errors.latitude}
            hint={t("form.latHint")}
          />
          <TextField
            label={t("form.longitude")}
            inputMode="decimal"
            autoComplete="off"
            value={lon}
            onChange={(v) => {
              setLon(v);
              setSaved(null);
            }}
            error={errors.longitude}
            hint={t("form.lonHint")}
          />
        </div>
      </fieldset>
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-[13px] font-semibold">{t("form.searchLegend")}</legend>
        <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={values.isDiscoverable === true}
            onChange={(e) => set("isDiscoverable", e.target.checked)}
            aria-describedby={[discoverHintId, errors.isDiscoverable || noCoordsWarning ? discoverErrId : ""].filter(Boolean).join(" ")}
            className="size-5 flex-none accent-(--accent)"
          />
          <span className="min-w-0 break-words">{t("form.discoverable")}</span>
        </label>
        <p id={discoverHintId} className="text-[13px] text-(--muted)">
          {t("form.discoverableHint")}
        </p>
        {errors.isDiscoverable || noCoordsWarning ? (
          <p id={discoverErrId} role="alert" className={ERROR_TEXT}>
            {t("form.noCoords")}
          </p>
        ) : null}
      </fieldset>
      {isEdit ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">{t("fields.status")}</legend>
          <CheckRow
            label={t("form.active")}
            hint={t("form.activeHint")}
            checked={values.isActive}
            onChange={(on) => set("isActive", on)}
          />
        </fieldset>
      ) : null}
      {confirmingOff ? (
        <div role="alertdialog" aria-label={t("form.deactivateLabel")} className="flex flex-col gap-3 rounded-xl bg-[#FFF1CC] p-4 text-[#5C3900]">
          <p className="text-sm">
            {t("form.deactivateInfo")}
          </p>
          <div className="flex flex-wrap gap-2">
            <PrimaryButton disabled={pending} onClick={() => void save()}>
              {t("form.deactivateConfirm")}
            </PrimaryButton>
            <SecondaryButton onClick={() => set("isActive", true)}>{t("form.keepActive")}</SecondaryButton>
          </div>
        </div>
      ) : null}
      {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
      {saved ? <SuccessBanner>{saved}</SuccessBanner> : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("saving") : isEdit ? tc("actions.save") : t("add")}
        </PrimaryButton>
        {onClose ? <SecondaryButton onClick={onClose}>{isEdit ? tc("actions.close") : tc("actions.cancel")}</SecondaryButton> : null}
      </div>
    </form>
  );
  return isEdit ? body : <Card as="div">{body}</Card>;
}
