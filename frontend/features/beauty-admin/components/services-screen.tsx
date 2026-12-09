"use client";

import { useRef, useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canManageCatalog, canSeeCosts, canViewInventory } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { useDuration } from "../use-i18n-helpers";
import { usePriceList } from "../hooks/use-beauty-admin";
import { useServiceCosts } from "../hooks/use-finance";
import { costSummary } from "../service-costs";
import { Badge, Card, PageHeader, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";
import { ServiceCostEditor } from "./service-cost-editor";
import { ServiceMaterialsEditor } from "./service-materials-editor";
import { ServiceForm } from "./service-form";

function ServicesView() {
  const t = useT("services");
  const fmt = useFormat();
  const durationLabel = useDuration();
  const costs = useServiceCosts();
  const prices = usePriceList();
  const [selected, setSelected] = useState<string | null>(null);
  const [materialsFor, setMaterialsFor] = useState<string | null>(null);
  const materialOpeners = useRef(new Map<string, HTMLButtonElement>());
  const openers = useRef(new Map<string, HTMLButtonElement>());
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [createdName, setCreatedName] = useState<string | null>(null);
  const [colorWarning, setColorWarning] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const rows = costs.data ?? [];
  const priceOf = (id: string) => prices.data?.find((p) => p.serviceId === id);
  const current = rows.find((r) => r.serviceId === selected);
  const materialsCurrent = rows.find((r) => r.serviceId === materialsFor);
  const showMaterials = canViewInventory(user);

  function close() {
    const id = selected;
    setSelected(null);
    // Фокус повертається на кнопку рядка після закриття редактора.
    if (id) setTimeout(() => openers.current.get(id)?.focus(), 0);
  }

  function closeMaterials() {
    const id = materialsFor;
    setMaterialsFor(null);
    if (id) setTimeout(() => materialOpeners.current.get(id)?.focus(), 0);
  }

  function closeForm() {
    setAdding(false);
    setTimeout(() => addButton.current?.focus(), 0);
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canManageCatalog(user) && !adding ? (
            <PrimaryButton
              ref={addButton}
              onClick={() => {
                setCreatedName(null);
                setColorWarning(null);
                setAdding(true);
              }}
            >
              {t("new")}
            </PrimaryButton>
          ) : null
        }
      />
      <div role="status" aria-live="polite">
        {createdName ? <p className="rounded-xl bg-[#DDF3E6] px-3.5 py-2.5 text-sm text-[#145A32]">{t("created", { name: createdName })}</p> : null}
        {colorWarning ? <p className="mt-2 rounded-xl bg-[#FBE4E4] px-3.5 py-2.5 text-sm text-[#8A1F1F]">{colorWarning}</p> : null}
      </div>
      {adding ? <ServiceForm onClose={closeForm} onCreated={(name, warning) => { setCreatedName(name); setColorWarning(warning ?? null); }} /> : null}
      <QueryState isPending={costs.isPending} isError={costs.isError} onRetry={() => costs.refetch()}>
        <Card>
          <Table headers={[t("col.service"), t("col.duration"), t("col.price"), t("col.cost"), t("col.locations"), ""]} minWidth={720}>
            {rows.map((r) => {
              const p = priceOf(r.serviceId);
              return (
                <tr key={r.serviceId} data-testid="service-row" className="border-t border-(--line)">
                  <td className={`${TD} font-semibold`}>{r.serviceName}</td>
                  <td className={`${TD} text-(--muted)`}>{p ? durationLabel(p.durationMinutes) : "—"}</td>
                  <td className={TD}>{p ? fmt.moneyExact(p.price) : "—"}</td>
                  <td className={TD} data-testid="service-cost-cell">
                    {costSummary(r.network, t, fmt)}
                  </td>
                  <td className={TD}>{r.locations.length > 0 ? <Badge tone="now">{t("separate", { count: r.locations.length })}</Badge> : <span className="text-(--muted)">—</span>}</td>
                  <td className={TD}>
                    <SecondaryButton
                      ref={(el) => {
                        if (el) openers.current.set(r.serviceId, el);
                      }}
                      aria-label={t("costAria", { name: r.serviceName })}
                      aria-expanded={selected === r.serviceId}
                      onClick={() => setSelected(r.serviceId)}
                    >
                      {t("change")}
                    </SecondaryButton>
                    {showMaterials ? (
                      <SecondaryButton
                        ref={(el) => {
                          if (el) materialOpeners.current.set(r.serviceId, el);
                        }}
                        className="ml-2"
                        aria-label={t("materialsAria", { name: r.serviceName })}
                        aria-expanded={materialsFor === r.serviceId}
                        onClick={() => setMaterialsFor(r.serviceId)}
                      >
                        {t("materials")}
                      </SecondaryButton>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </Table>
          {rows.length === 0 ? <p className="mt-3 text-sm text-(--muted)">{t("empty")}</p> : null}
        </Card>
      </QueryState>
      {current ? <ServiceCostEditor key={current.serviceId} serviceId={current.serviceId} serviceName={current.serviceName} price={priceOf(current.serviceId)?.price} onClose={close} /> : null}
      {materialsCurrent ? <ServiceMaterialsEditor key={materialsCurrent.serviceId} serviceId={materialsCurrent.serviceId} serviceName={materialsCurrent.serviceName} onClose={closeMaterials} /> : null}
    </>
  );
}

export function ServicesScreen() {
  const t = useT("services");
  const { user } = useAuth();
  if (!canSeeCosts(user)) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Card>
          <p role="note" className="text-sm">
            {t("noAccess")}
          </p>
        </Card>
      </>
    );
  }
  return <ServicesView />;
}
