import { ukT } from "@/lib/i18n/uk";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { humanizeInventoryError, type InventoryT } from "./logic";

/** Ліміти ADR-027 / §33.22.2 (дефолти сервера; сервер лишається авторитетним). */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_MAX_COUNT = 8;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const UK: InventoryT = ukT("inventory");
type Key = Parameters<InventoryT>[0];

/** Клієнтська перевірка перед відправкою; повертає текст помилки або `null`. */
export function validateImageFile(file: { type: string; size: number }, currentCount: number, t: InventoryT = UK): string | null {
  if (currentCount >= IMAGE_MAX_COUNT) return t("image.maxCount", { max: IMAGE_MAX_COUNT });
  if (!IMAGE_TYPES.includes(file.type)) return t("imageError.unsupported_image_type");
  if (file.size > IMAGE_MAX_BYTES) return t("imageError.file_too_large");
  if (file.size === 0) return t("image.fileEmpty");
  return null;
}

export const IMAGE_MAX_SIDE = 2560;

/** Розмір після зменшення так, щоб довша сторона ≤ `max`; `null` = зменшення не потрібне. */
export function fitSize(w: number, h: number, max = IMAGE_MAX_SIDE): { width: number; height: number } | null {
  const long = Math.max(w, h);
  if (long <= max) return null;
  const k = max / long;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * Зменшує зображення в браузері до довшої сторони ≤2560 (ADR-027 §2.5) зі збереженням типу.
 * Будь-який збій (немає canvas/декодера, результат не менший) - повертає оригінал; сервер лишається авторитетним.
 */
export async function downscaleImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitSize(bitmap.width, bitmap.height);
    if (!size) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.9));
    if (!blob || blob.type !== file.type || blob.size === 0 || blob.size >= file.size) return file;
    return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}

/** Нова послідовність id після переміщення елемента `index` на `dir` (-1 вгору, +1 вниз); без змін поза межами. */
export function moveId(ids: readonly string[], index: number, dir: -1 | 1): string[] {
  const to = index + dir;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Відповіді без нашого коду (напр. HTML від nginx на 413) розпізнаємо за статусом. */
const IMAGE_BY_STATUS: Record<number, string> = { 413: "file_too_large", 415: "unsupported_image_type", 503: "media_busy" };

type Other = (e: unknown, fallback?: string) => string;

/** Помилки логотипу закладу: коди контракту location-logo, решта - як у фото товарів. */
export function humanizeLogoError(e: unknown, t: InventoryT = UK, other?: Other): string {
  if (e instanceof BeautyApiError && t.has(`logoError.${e.code}`)) return t(`logoError.${e.code}` as Key);
  return humanizeImageError(e, t, other);
}

export function humanizeImageError(e: unknown, t: InventoryT = UK, other?: Other): string {
  if (e instanceof BeautyApiError) {
    const code = t.has(`imageError.${e.code}`) ? e.code : IMAGE_BY_STATUS[e.status];
    if (code) return t(`imageError.${code}` as Key, { max: IMAGE_MAX_COUNT });
  }
  return humanizeInventoryError(e, t("image.fallback"), t, other);
}
