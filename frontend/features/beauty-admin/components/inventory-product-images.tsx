"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useInventoryProduct, useProductImageMutations } from "../hooks/use-inventory";
import { IMAGE_ACCEPT, IMAGE_MAX_COUNT, humanizeImageError, moveId, validateImageFile } from "../inventory/images";
import { useInventoryText } from "../use-i18n-helpers";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { ErrorBanner, SuccessBanner } from "./staff-parts";
import { PrimaryButton, SecondaryButton } from "./ui";

/** Галерея фото в картці товару (ADR-027, §33.22). Дії (додати, видалити, порядок) - лише за `canEdit` (`canEditCatalog`). */
export function ProductImages({ productId, productName, canEdit }: { productId: string; productName: string; canEdit: boolean }) {
  const { t } = useInventoryText();
  const errors = useErrorText();
  const detail = useInventoryProduct(productId);
  const { upload, remove, reorder } = useProductImageMutations(productId);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmText = useRef<HTMLParagraphElement>(null);
  const busy = upload.isPending || remove.isPending || reorder.isPending;

  useEffect(() => {
    if (confirmId) confirmText.current?.focus();
  }, [confirmId]);

  if (detail.isPending) return <p role="status" className="text-sm text-(--muted)">{t("photos.loading")}</p>;
  if (detail.isError) return <ErrorBanner>{t("photos.loadError")}</ErrorBanner>;

  const images = detail.data.images;
  const ids = images.map((i) => i.id);

  async function run(action: () => Promise<unknown>, done: string) {
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(done);
    } catch (e) {
      setError(humanizeImageError(e, t, errors.error));
    }
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const problem = validateImageFile(file, images.length, t);
    if (problem) {
      setMessage(null);
      setError(problem);
      return;
    }
    void run(() => upload.mutateAsync(file), t("photos.added"));
  }

  async function move(index: number, dir: -1 | 1) {
    await run(() => reorder.mutateAsync(moveId(ids, index, dir)), t("photos.moved", { n: index + 1, to: index + dir + 1, total: ids.length }));
  }

  async function doRemove(id: string) {
    setConfirmId(null);
    await run(() => remove.mutateAsync(id), t("photos.removed"));
    // Кнопка, що мала фокус, зникла: повертаємо фокус на заголовок галереї.
    heading.current?.focus();
  }

  return (
    <section aria-label={t("photos.section")} className="flex flex-col gap-3">
      <h3 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
        {t("photos.title")}
      </h3>
      <p className="text-[13px] text-(--muted)">
        {t("photos.hint", { max: IMAGE_MAX_COUNT })}
      </p>
      {images.length === 0 ? (
        <p className="text-sm text-(--muted)">{t("photos.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-3 p-0">
          {images.map((img, i) => (
            <li key={img.id} className="flex w-32 flex-col gap-2 rounded-xl border border-(--line-strong) p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- зовнішній URL із DTO, без next/image-домену */}
              <img src={img.thumbUrl} alt={t("photos.alt", { n: i + 1, total: images.length, name: productName })} width={112} height={112} loading="lazy" className="h-28 w-28 rounded-lg bg-(--line) object-cover" />
              {i === 0 ? <span className="text-[12px] text-(--muted)">{t("photos.main")}</span> : null}
              {canEdit ? (
                <div className="flex flex-wrap gap-1">
                  <SecondaryButton disabled={busy || i === 0} onClick={() => void move(i, -1)} aria-label={t("photos.up", { n: i + 1 })}>
                    ↑
                  </SecondaryButton>
                  <SecondaryButton disabled={busy || i === images.length - 1} onClick={() => void move(i, 1)} aria-label={t("photos.down", { n: i + 1 })}>
                    ↓
                  </SecondaryButton>
                  <SecondaryButton disabled={busy} onClick={() => setConfirmId(img.id)} aria-label={t("photos.removeAria", { n: i + 1 })}>
                    {t("shared.delete")}
                  </SecondaryButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit && confirmId ? (
        <div role="group" aria-labelledby="confirm-img-t" className="flex flex-col gap-3 rounded-xl bg-[#FFF1CC] p-4 text-[#5C3900]">
          <p id="confirm-img-t" ref={confirmText} tabIndex={-1} className="text-sm font-semibold outline-none">
            {t("photos.confirm", { n: ids.indexOf(confirmId) + 1 })}
          </p>
          <div className="flex flex-wrap gap-2">
            <PrimaryButton disabled={busy} onClick={() => void doRemove(confirmId)}>
              {t("photos.yes")}
            </PrimaryButton>
            <SecondaryButton onClick={() => setConfirmId(null)}>{t("shared.cancel")}</SecondaryButton>
          </div>
        </div>
      ) : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" accept={IMAGE_ACCEPT} hidden tabIndex={-1} onChange={onPick} data-testid="product-image-input" />
          <SecondaryButton disabled={busy || images.length >= IMAGE_MAX_COUNT} onClick={() => fileInput.current?.click()}>
            {upload.isPending ? t("shared.loading") : t("photos.add")}
          </SecondaryButton>
        </div>
      ) : null}
      <div aria-live="polite">
        {message ? <SuccessBanner>{message}</SuccessBanner> : null}
        {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      </div>
    </section>
  );
}
