"use client";

import { useT } from "@/lib/i18n";
import Link from "next/link";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canViewInventory } from "@/features/beauty-auth/permissions";
import { useUnreadAlertCount } from "../hooks/use-staff-alerts";
import { Icon } from "./icons";

/** Верхня смуга для широких екранів: дзвінок складських сповіщень, аватар. На вузьких — шапка з меню. */
export function TopBar() {
  const t = useT("shell");
  const { user } = useAuth();
  const inventory = canViewInventory(user);
  const unread = useUnreadAlertCount(inventory).data ?? 0;
  return (
    <div className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 bg-(--page)/80 px-8 shadow-(--shadow-soft) backdrop-blur-xl max-lg:hidden">
      <label className="flex items-center gap-2 rounded-lg bg-white px-4 py-1 shadow-(--shadow-soft)">
        <Icon name="search" size={20} className="text-(--outline)" />
        <span className="sr-only">{t("search.label")}</span>
        <input
          type="search"
          disabled
          title={t("search.unavailable")}
          placeholder={t("search.placeholder")}
          className="t-body-sm w-64 border-0 bg-transparent text-(--ink) outline-none placeholder:text-(--outline) disabled:cursor-not-allowed"
        />
      </label>
      <div className="flex items-center gap-4">
        {inventory ? (
          <Link href="/beauty/inventory/alerts" className="relative rounded-lg p-1 text-(--on-surface-variant) transition-all hover:bg-(--surface-container-high) hover:text-(--ink)">
            <Icon name="bell" size={22} />
            {unread > 0 ? <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-2 rounded-full bg-(--secondary)" /> : null}
            <span className="sr-only">{unread > 99 ? t("alerts.many") : unread > 0 ? t("alerts.new", { count: unread }) : t("alerts.label")}</span>
          </Link>
        ) : null}
        <span role="img" aria-label={user.fullName} title={user.fullName} className="flex size-8 items-center justify-center rounded-full bg-(--accent) text-white">
          <Icon name="user" size={18} />
        </span>
      </div>
    </div>
  );
}
