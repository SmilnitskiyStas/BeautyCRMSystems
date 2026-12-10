"use client";

import { useState } from "react";
import { useInventoryCategories, useInventoryProducts } from "../hooks/use-inventory";
import { filterProductsByCategory, productCategoryLabel } from "../inventory/categories";
import { useInventoryText } from "../use-i18n-helpers";
import type { Product, ProductPurpose } from "../inventory/types";
import { CategoryPicker } from "./category-picker";
import { InputField, InventoryPage, LoadMore, SelectField } from "./inventory-parts";
import { ProductForm } from "./inventory-product-form";
import { Badge, Card, EmptyState, PrimaryButton, QueryState, SecondaryButton, Table, TD } from "./ui";

const PURPOSES: ProductPurpose[] = ["sale", "salon_use", "both"];

/** `/beauty/inventory/products`: каталог товарів. Створення/зміна - за `canEditCatalog`; налаштування по закладах - за `canManage`. */
export function InventoryProductsScreen() {
  const inv = useInventoryText();
  const t = inv.t;
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [purpose, setPurpose] = useState("");
  const [active, setActive] = useState<"true" | "false" | "all">("true");
  const [editing, setEditing] = useState<Product | "new" | null>(null);

  const q = useInventoryProducts({
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(purpose ? { purpose: purpose as ProductPurpose } : {}),
    active,
    take: 50,
  });
  const categories = useInventoryCategories();
  // TODO: серверний фільтр `categoryId`, коли бекенд його підтримає; зараз фільтруємо вже завантажені товари.
  const items = filterProductsByCategory(q.items, categories.data ?? [], category);

  return (
    <InventoryPage
      title={t("section.products")}
      subtitle={t("products.subtitle")}
      actions={(scope) => (scope.canEditCatalog && editing === null ? <PrimaryButton onClick={() => setEditing("new")}>{t("form.addProduct")}</PrimaryButton> : null)}
    >
      {(scope) => (
        <>
          {editing ? (
            <ProductForm key={editing === "new" ? "new" : editing.id} product={editing === "new" ? null : editing} scope={scope} onClose={() => setEditing(null)} />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InputField label={t("products.search")} value={search} onChange={setSearch} />
            <CategoryPicker label={t("shared.category")} categories={categories.data ?? []} value={category || null} onChange={(id) => setCategory(id ?? "")} noneLabel={t("products.allCategories")} />
            <SelectField
              label={t("form.purpose")}
              value={purpose}
              onChange={setPurpose}
              placeholder={t("products.anyPurpose")}
              options={PURPOSES.map((p) => ({ value: p, label: t(`purpose.${p}`) }))}
            />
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
            {items.length === 0 ? (
              <Card>
                <EmptyState>{scope.canEditCatalog ? t("products.emptyEdit") : t("products.empty")}</EmptyState>
              </Card>
            ) : (
              <Card>
                <Table
                  caption={t("section.products")}
                  headers={[t("shared.product"), t("shared.category"), t("products.unitShort"), t("form.barcode"), t("shared.supplier"), t("form.purpose"), t("form.salePrice"), ...(scope.costs !== "none" ? [t("form.purchasePrice")] : []), t("products.minStock"), t("shared.status"), t("shared.actions")]}
                  minWidth={980}
                >
                  {items.map((p) => (
                    <tr key={p.id} className="border-t border-(--line)">
                      <th scope="row" className={`${TD} text-left font-semibold`}>
                        <div className="flex items-center gap-2">
                          {p.imageUrl ? (
                            // Декоративна мініатюра: назва товару поруч у тексті, тож alt порожній (WCAG H67).
                            // eslint-disable-next-line @next/next/no-img-element -- зовнішній URL із DTO
                            <img src={p.imageUrl} alt="" width={40} height={40} loading="lazy" className="h-10 w-10 shrink-0 rounded-lg bg-(--line) object-cover" />
                          ) : (
                            <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-lg bg-(--line)" />
                          )}
                          <span>
                            {p.name}
                            {p.trackExpiry ? <span className="block text-[13px] font-normal text-(--muted)">{t("products.withExpiry")}</span> : null}
                          </span>
                        </div>
                      </th>
                      <td className={TD}>
                        {(() => {
                          const l = productCategoryLabel(p);
                          return l ? (
                            <>
                              {l.text}
                              {l.legacy ? <span className="text-(--muted)">{t("products.legacyText")}</span> : null}
                            </>
                          ) : (
                            "—"
                          );
                        })()}
                      </td>
                      <td className={TD}>{inv.unit(p.unit)}</td>
                      <td className={TD}>{p.barcode ?? "—"}</td>
                      <td className={TD}>{p.supplier?.name ?? "—"}</td>
                      <td className={TD}>{t(`purpose.${p.purpose}`)}</td>
                      <td className={TD}>
                        {p.purpose === "salon_use" ? (
                          "—"
                        ) : p.salePrice === null ? (
                          <span className="text-[#8A5A00]">{t("products.noPrice")}</span>
                        ) : (
                          inv.money(p.salePrice)
                        )}
                      </td>
                      {scope.costs !== "none" ? <td className={TD}>{p.purchasePrice === null || p.purchasePrice === undefined ? "—" : inv.money(p.purchasePrice)}</td> : null}
                      <td className={TD}>{p.minStock !== null && p.minStock > 0 ? inv.quantity(p.minStock, p.unit) : "—"}</td>
                      <td className={TD}>{p.isActive ? <Badge tone="ok">{t("shared.activeOne")}</Badge> : <Badge tone="neutral">{t("shared.inactiveOne")}</Badge>}</td>
                      <td className={TD}>
                        <SecondaryButton onClick={() => setEditing(p)} aria-label={scope.canEditCatalog ? t("products.editAria", { name: p.name }) : t("products.openAria", { name: p.name })}>
                          {scope.canEditCatalog ? t("shared.edit") : t("shared.open")}
                        </SecondaryButton>
                      </td>
                    </tr>
                  ))}
                </Table>
                <div className="mt-3">
                  <LoadMore hasMore={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} shown={items.length} />
                </div>
              </Card>
            )}
          </QueryState>
        </>
      )}
    </InventoryPage>
  );
}
