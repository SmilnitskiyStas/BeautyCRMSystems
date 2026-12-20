"use client";

import { useT } from "@/lib/i18n";
import { accessOf } from "@/features/beauty-auth/access";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canManageTelegramLink } from "../inventory/telegram-link";
import { TelegramLinkCard } from "./telegram-link-card";
import { Card, EmptyState, PageHeader, TextLink } from "./ui";

/** `/beauty/settings/notifications` (§32.24.9): сповіщення складу в Telegram. Права дзеркалять backend: лише owner і модуль `beauty_inventory`. */
export function TelegramNotificationsScreen() {
  const t = useT("settings");
  const allowed = canManageTelegramLink(accessOf(useAuth().user));
  return (
    <>
      <PageHeader title={t("notifications.title")} subtitle={t("notifications.subtitle")} />
      <div className="grid grid-cols-1 items-start gap-6">
        {allowed ? (
          <TelegramLinkCard />
        ) : (
          <Card>
            <EmptyState>{t("notifications.unavailable")}</EmptyState>
          </Card>
        )}
        <TextLink href="/beauty/settings">{t("notifications.toSettings")}</TextLink>
      </div>
    </>
  );
}

/** Посилання на екран сповіщень (налаштування, алерти складу): лише owner з модулем `beauty_inventory`. */
export function TelegramSettingsLink() {
  const t = useT("settings");
  if (!canManageTelegramLink(accessOf(useAuth().user))) return null;
  return <TextLink href="/beauty/settings/notifications">{t("notifications.link")}</TextLink>;
}
