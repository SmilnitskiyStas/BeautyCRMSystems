"use client";

import { useT } from "@/lib/i18n";
import Link from "next/link";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canManageCatalog } from "@/features/beauty-auth/permissions";
import { useLocations, useServices, useStaff } from "../hooks/use-beauty-admin";
import { Card } from "./ui";

/** «З чого почати» (owner/admin): кроки початкового налаштування зі станом; зникає, коли всі виконано. */
export function OnboardingChecklist() {
  const t = useT("onboarding");
  const { user } = useAuth();
  const allowed = user ? canManageCatalog(user) : false;
  const locations = useLocations(allowed);
  const staff = useStaff(allowed);
  const services = useServices(allowed);

  if (!allowed) return null;
  // Поки дані не завантажені (або запит впав) - нічого не показуємо, щоб не блимати хибним «не виконано».
  if (!locations.data || !staff.data || !services.data) return null;

  const steps = [
    { id: "locations", done: locations.data.length > 0, title: t("locations.title"), action: t("locations.action"), href: "/beauty/locations" },
    { id: "staff", done: staff.data.length > 0, title: t("staff.title"), action: t("staff.action"), href: "/beauty/staff" },
    { id: "services", done: services.data.length > 0, title: t("services.title"), action: t("services.action"), href: "/beauty/services" },
  ];
  if (steps.every((s) => s.done)) return null;
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <Card as="section" className="flex flex-col gap-3">
        <h2 id="onboarding-title" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-(--muted)">
          {t("progress", { done: doneCount, total: steps.length })}
        </p>
        <ol className="flex flex-col">
          {steps.map((s, i) => (
            <li key={s.id} data-done={s.done} className="flex flex-wrap items-center gap-3 border-t border-(--line) py-2">
              <span className="min-w-0 flex-1 text-[15px] font-semibold">
                {i + 1}. {s.title}
                <span className={`ml-2 text-[13px] font-normal ${s.done ? "text-(--muted)" : ""}`}>
                  {s.done ? t("done") : t("notDone")}
                </span>
              </span>
              {s.done ? null : (
                <Link href={s.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-(--accent) underline">
                  {s.action}
                </Link>
              )}
            </li>
          ))}
        </ol>
    </Card>
  );
}
