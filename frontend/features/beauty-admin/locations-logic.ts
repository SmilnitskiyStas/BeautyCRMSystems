import type { Currency, Locale, Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import type { LocationInput } from "./types";

export const DEFAULT_TIMEZONE = "Europe/Kyiv";

/** Дефолти нового закладу за мовою UI (§37.6); валюта наявної мережі має пріоритет. */
export const NEW_LOCATION_DEFAULTS: Record<Locale, { timezone: string; currency: Currency }> = {
  uk: { timezone: DEFAULT_TIMEZONE, currency: "UAH" },
  pl: { timezone: "Europe/Warsaw", currency: "PLN" },
};
const SHAPE = /^(UTC|[A-Za-z]+(?:[_-][A-Za-z]+)*(?:\/[A-Za-z0-9_+-]+)+)$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;

/** IANA-зона: форма `Region/City` (або UTC) і розпізнається середовищем. */
export function isValidTimeZone(tz: string): boolean {
  const v = tz.trim();
  if (!SHAPE.test(v)) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

let cached: string[] | null = null;
/** Усі IANA-зони середовища (для пошуку); `Europe/Kyiv` додається, якщо рушій віддає лише `Europe/Kiev`. */
export function timeZoneOptions(): string[] {
  if (cached) return cached;
  let list: string[] = [];
  try {
    const sv = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    list = sv ? sv("timeZone") : [];
  } catch {
    list = [];
  }
  if (list.length === 0) list = ["Europe/Kyiv", "Europe/Warsaw", "Europe/London", "Europe/Berlin", "America/New_York", "Pacific/Auckland", "UTC"];
  if (!list.includes(DEFAULT_TIMEZONE)) list = [DEFAULT_TIMEZONE, ...list];
  if (!list.includes("UTC")) list = [...list, "UTC"];
  cached = list;
  return list;
}

export type LocationErrors = Partial<Record<"name" | "address" | "phone" | "timezone" | "latitude" | "longitude" | "isDiscoverable", string>>;

export interface ParsedCoordinates {
  /** Обидва `null` = координати не задано (для PUT це «очистити»). */
  latitude: number | null;
  longitude: number | null;
  errors: Pick<LocationErrors, "latitude" | "longitude">;
}

const DECIMAL = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;

function parseCoordinate(raw: string, min: number, max: number, rangeMsg: string, t: Translator<"locations">): { value: number | null; error?: string } {
  const text = raw.trim();
  if (text === "") return { value: null };
  if (!DECIMAL.test(text)) return { value: null, error: t("validation.number") };
  const n = Number(text.replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max) return { value: null, error: rangeMsg };
  return { value: Math.round(n * 1e6) / 1e6 };
}

/** Широта/довгота (§28.11): необов'язкові, лише парою; кома або крапка; округлення до 6 знаків. */
export function parseCoordinates(latRaw: string, lonRaw: string, t: Translator<"locations"> = ukT("locations")): ParsedCoordinates {
  const lat = parseCoordinate(latRaw, -90, 90, t("validation.latRange"), t);
  const lon = parseCoordinate(lonRaw, -180, 180, t("validation.lonRange"), t);
  const errors: ParsedCoordinates["errors"] = {};
  if (lat.error) errors.latitude = lat.error;
  if (lon.error) errors.longitude = lon.error;
  if (!errors.latitude && !errors.longitude) {
    if (lat.value !== null && lon.value === null) errors.longitude = t("validation.lonMissing");
    if (lon.value !== null && lat.value === null) errors.latitude = t("validation.latMissing");
  }
  const ok = Object.keys(errors).length === 0;
  return { latitude: ok ? lat.value : null, longitude: ok ? lon.value : null, errors };
}

/** Число з API -> текст поля (крапка). */
export const coordinateText = (v: number | null | undefined): string => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

export function validateLocation(v: LocationInput, t: Translator<"locations"> = ukT("locations")): LocationErrors {
  const e: LocationErrors = {};
  const name = v.name.trim();
  if (name.length < 2 || name.length > 100) e.name = t("validation.name");
  if (v.address.trim().length > 200) e.address = t("validation.address");
  if (v.phone.trim() && !PHONE.test(v.phone.trim())) e.phone = t("validation.phone");
  if (!isValidTimeZone(v.timezone)) e.timezone = t("validation.timezone");
  return e;
}
