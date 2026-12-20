"use client";

import Link from "next/link";
import { useState } from "react";
import { todayInZone } from "../../beauty-shared/zone-time";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useCancelStocktake, usePostStocktake, useSaveStocktakeLines, useStocktake } from "../hooks/use-inventory";
import { isYmd, numberToField, parseQuantity, stocktakeDifference } from "../inventory/logic";
import { useInventoryText } from "../use-i18n-helpers";
import type { InventoryScope, Stocktake, StocktakeLineInput } from "../inventory/types";
import { ErrorSummary, InputField, InventoryPage, locationName, quantityInputMode, useFocusInvalid } from "./inventory-parts";
import { ModalDialog } from "./modal-dialog";
import { ErrorBanner, SuccessBanner } from "./staff-parts";
import { STOCKTAKE_TONE } from "./inventory-stocktakes-screen";
import { Badge, Card, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";

interface Draft {
  counted: string;
  surplus: string;
}

function Detail({ id, scope }: { id: string; scope: InventoryScope }) {
  const inv = useInventoryText();
  const t = inv.t;
  const q = useStocktake(id);
  const save = useSaveStocktakeLines(id);
  const post = usePostStocktake(id);
  const cancel = useCancelStocktake(id);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, { counted?: string; surplus?: string }>>({});
  const [attachInvalid, requestInvalid] = useFocusInvalid<HTMLDivElement>();
  const [serverError, setServerError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"post" | "cancel" | null>(null);

  const st = q.data;
  if (!st) {
    return (
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {null}
      </QueryState>
    );
  }
  const location = scope.locations.find((l) => l.id === st.locationId);
  const editable = st.status === "draft" && location?.canManage === true;
  const today = todayInZone(location?.timezone, new Date());
  const busy = save.isPending || post.isPending || cancel.isPending;

  const serverDraft = (productId: string): Draft => {
    const l = st.lines.find((x) => x.product.id === productId)!;
    return { counted: numberToField(l.countedQuantity), surplus: l.surplusExpiresOn ?? "" };
  };
  const draftOf = (productId: string): Draft => drafts[productId] ?? serverDraft(productId);
  const isDirty = (productId: string) => {
    const d = drafts[productId];
    if (!d) return false;
    const s = serverDraft(productId);
    return d.counted !== s.counted || d.surplus !== s.surplus;
  };
  const dirtyIds = st.lines.map((l) => l.product.id).filter(isDirty);

  const setDraft = (productId: string, patch: Partial<Draft>) => {
    setDrafts((cur) => ({ ...cur, [productId]: { ...draftOf(productId), ...patch } }));
    setMessage(null);
  };

  /** Валідація змінених рядків; повертає рядки для `PUT` або `null`. */
  function collect(): StocktakeLineInput[] | null {
    const next: typeof errors = {};
    const out: StocktakeLineInput[] = [];
    for (const pid of dirtyIds) {
      const line = st!.lines.find((l) => l.product.id === pid)!;
      const d = draftOf(pid);
      const e: { counted?: string; surplus?: string } = {};
      let counted: number | null = null;
      if (d.counted.trim() !== "") {
        const r = parseQuantity(d.counted, line.product.unit, { allowZero: true }, t);
        if (r.error !== undefined) e.counted = r.error;
        else counted = r.value;
      }
      const surplus = d.surplus.trim();
      if (surplus && (!isYmd(surplus) || surplus < today)) e.surplus = !isYmd(surplus) ? t("valid.date") : t("valid.expiryPassed");
      if (Object.keys(e).length > 0) next[pid] = e;
      out.push({ productId: pid, countedQuantity: counted, surplusExpiresOn: surplus || null });
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      requestInvalid();
      return null;
    }
    return out;
  }

  const fail = (e: unknown, fallback: string) => {
    setServerError(inv.error(e, fallback));
    if (e instanceof BeautyApiError && (e.code === "stocktake_version_conflict" || e.code === "stocktake_closed")) void q.refetch();
  };

  async function saveDrafts(): Promise<Stocktake | null> {
    const lines = collect();
    if (!lines) return null;
    if (lines.length === 0) return st!;
    const saved = await save.mutateAsync({ expectedVersion: st!.version, lines });
    setDrafts({});
    return saved;
  }

  async function onSave() {
    setServerError(null);
    try {
      const saved = await saveDrafts();
      if (saved) setMessage(t("stocktake.saved"));
    } catch (e) {
      fail(e, t("stocktake.saveError"));
    }
  }

  function openPost() {
    setServerError(null);
    if (!collect()) return;
    setDialog("post");
  }

  async function onPost() {
    setServerError(null);
    try {
      const saved = await saveDrafts();
      if (!saved) {
        setDialog(null);
        return;
      }
      const res = await post.mutateAsync(saved.version);
      setDialog(null);
      setMessage(res.operation ? t("stocktake.postedDirty") : t("stocktake.postedClean"));
    } catch (e) {
      setDialog(null);
      fail(e, t("stocktake.postError"));
    }
  }

  async function onCancel() {
    setServerError(null);
    try {
      await cancel.mutateAsync(st!.version);
      setDialog(null);
      setMessage(t("stocktake.cancelled"));
    } catch (e) {
      setDialog(null);
      fail(e, t("stocktake.cancelError"));
    }
  }

  const countedNow = st.lines.filter((l) => draftOf(l.product.id).counted.trim() !== "").length;
  const diffs = st.lines.filter((l) => {
    const d = draftOf(l.product.id).counted.trim();
    const parsed = d === "" ? null : parseQuantity(d, l.product.unit, { allowZero: true });
    return parsed && parsed.error === undefined && stocktakeDifference(l.expectedQuantity, parsed.value, l.expectedShortage) !== 0;
  }).length;

  return (
    <>
      <Card as="div" className="flex flex-wrap items-center gap-3">
        <Badge tone={STOCKTAKE_TONE[st.status]}>{t(`stocktake.status.${st.status}`)}</Badge>
        <p className="text-sm">
          {t(st.postedAt ? "stocktake.headerPosted" : "stocktake.header", {
            name: locationName(scope.locations, st.locationId),
            date: inv.fmt.dateTime(st.createdAt, location?.timezone),
            posted: st.postedAt ? inv.fmt.dateTime(st.postedAt, location?.timezone) : "",
          })}
        </p>
        {st.note ? <p className="text-sm text-(--muted)">{st.note}</p> : null}
        <p role="status" className="ml-auto text-sm text-(--muted)">
          {t("stocktake.countedOf", { counted: countedNow, total: st.lines.length })}
        </p>
      </Card>
      {st.status === "draft" ? (
        <p className="text-sm text-(--muted)">
          {t("stocktake.draftHint")}
        </p>
      ) : null}
      <ErrorSummary count={Object.values(errors).reduce((n, e) => n + Object.keys(e).length, 0)} />
      <Card>
        <div ref={attachInvalid}>
        <Table caption={t("stocktake.caption")} headers={[t("shared.product"), t("stocktake.expected"), t("stocktake.counted"), t("stocktake.difference"), ...(editable ? [t("stocktake.surplusExpiry")] : [])]} minWidth={760}>
          {st.lines.map((l) => {
            const pid = l.product.id;
            const d = draftOf(pid);
            const parsed = d.counted.trim() === "" ? null : parseQuantity(d.counted, l.product.unit, { allowZero: true }, t);
            const liveDiff = editable ? (parsed && parsed.error === undefined ? stocktakeDifference(l.expectedQuantity, parsed.value, l.expectedShortage) : null) : l.difference;
            const e = errors[pid];
            return (
              <tr key={pid} className="border-t border-(--line) align-top">
                <th scope="row" className={`${TD} text-left font-semibold`}>
                  {l.product.name}
                </th>
                <td className={TD}>
                  {l.expectedQuantity === null ? "—" : inv.quantity(l.expectedQuantity, l.product.unit)}
                  {l.expectedShortage !== null && l.expectedShortage > 0 ? (
                    <span className="block text-[13px] font-semibold text-[#7A4B00]">{t("stocktake.expectedShortage", { quantity: inv.quantity(l.expectedShortage, l.product.unit) })}</span>
                  ) : null}
                </td>
                <td className={TD}>
                  {editable ? (
                    <InputField
                      label={t("stocktake.countedFor", { name: l.product.name })}
                      inputMode={quantityInputMode(l.product.unit)}
                      value={d.counted}
                      onChange={(v) => setDraft(pid, { counted: v })}
                      suffix={inv.unit(l.product.unit)}
                      error={e?.counted}
                    />
                  ) : l.countedQuantity === null ? (
                    "—"
                  ) : (
                    inv.quantity(l.countedQuantity, l.product.unit)
                  )}
                </td>
                <td className={`${TD} whitespace-nowrap font-semibold ${liveDiff ? (liveDiff < 0 ? "text-[#8A1F1F]" : "text-[#145A32]") : ""}`}>
                  {liveDiff === null ? "—" : liveDiff === 0 ? t("stocktake.noDiff") : inv.signed(liveDiff, l.product.unit)}
                </td>
                {editable ? (
                  <td className={TD}>
                    {liveDiff !== null && liveDiff > 0 ? (
                      <InputField
                        label={t("stocktake.surplusFor", { name: l.product.name })}
                        type="date"
                        value={d.surplus}
                        onChange={(v) => setDraft(pid, { surplus: v })}
                        error={e?.surplus}
                        hint={t("stocktake.surplusHint")}
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </Table>
        </div>
      </Card>
      <div className="flex flex-col gap-2">
        {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
        {message ? <SuccessBanner>{message}</SuccessBanner> : null}
      </div>
      {editable ? (
        <div className="flex flex-wrap gap-2">
          <SecondaryButton disabled={busy || dirtyIds.length === 0} onClick={() => void onSave()}>
            {save.isPending ? t("shared.saving") : t("stocktake.save")}
          </SecondaryButton>
          <PrimaryButton disabled={busy} onClick={openPost}>
            {t("stocktake.post")}
          </PrimaryButton>
          <SecondaryButton disabled={busy} onClick={() => setDialog("cancel")}>
            {t("stocktake.cancel")}
          </SecondaryButton>
        </div>
      ) : null}
      {dialog === "post" ? (
        <ModalDialog
          title={t("stocktake.postTitle")}
          busy={busy}
          onClose={() => setDialog(null)}
          actions={
            <>
              <PrimaryButton disabled={busy} onClick={() => void onPost()}>
                {busy ? t("stocktake.posting") : t("stocktake.yesPost")}
              </PrimaryButton>
              <SecondaryButton disabled={busy} onClick={() => setDialog(null)}>
                {t("shared.back")}
              </SecondaryButton>
            </>
          }
        >
          <p>
            {t("stocktake.postSummary", { counted: countedNow, diffs })}
          </p>
          <p>{t("stocktake.untouched")}</p>
        </ModalDialog>
      ) : null}
      {dialog === "cancel" ? (
        <ModalDialog
          title={t("stocktake.cancelTitle")}
          busy={busy}
          onClose={() => setDialog(null)}
          actions={
            <>
              <PrimaryButton disabled={busy} onClick={() => void onCancel()}>
                {busy ? t("stocktake.cancelling") : t("stocktake.yesCancel")}
              </PrimaryButton>
              <SecondaryButton disabled={busy} onClick={() => setDialog(null)}>
                {t("shared.back")}
              </SecondaryButton>
            </>
          }
        >
          <p>{t("stocktake.cancelText")}</p>
        </ModalDialog>
      ) : null}
    </>
  );
}

/** `/beauty/inventory/stocktakes/{id}`: чернетка з підрахунками, `expectedVersion` при збереженні/проведенні. */
export function InventoryStocktakeDetailScreen({ id }: { id: string }) {
  const { t } = useInventoryText();
  return (
    <InventoryPage title={t("stocktake.title")} subtitle={<Link href="/beauty/inventory/stocktakes" className="underline">{t("stocktake.toList")}</Link>}>
      {(scope) => <Detail id={id} scope={scope} />}
    </InventoryPage>
  );
}
