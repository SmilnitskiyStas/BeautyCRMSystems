"use client";

import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { canSeeCouponHint } from "@/features/beauty-auth/permissions";
import { useFormat, useT } from "@/lib/i18n";
import { hintLabel } from "../marketing/logic";
import type { Appointment } from "../types";
import { Badge } from "./ui";

/**
 * Позначка «Записано за купоном» на записі (§26.11.4): назва акції купона й знижка. Повного коду немає ніколи;
 * `codeHint` (останні 3 символи) бачать лише owner/admin - для specialist у DOM його немає.
 */
export function CouponBadge({ appt }: { appt: Pick<Appointment, "coupon" | "priceFinal" | "priceOriginal"> }) {
  const { user } = useAuth();
  const t = useT("clients");
  const fmt = useFormat();
  if (!appt.coupon || appt.coupon.outcome !== "applied") return null;
  // Без цін (немає права на списку, §30.5) знижку не рахуємо й не показуємо.
  const original = appt.priceOriginal ?? appt.priceFinal;
  const saved = typeof original === "number" && typeof appt.priceFinal === "number" ? Math.max(0, original - appt.priceFinal) : 0;
  const hint = canSeeCouponHint(user) ? appt.coupon.codeHint : undefined;
  return (
    <div data-testid="coupon-badge" className="flex flex-col gap-0.5">
      <Badge tone="vip" className="self-start">{t("profile.coupon")}</Badge>
      <span className="text-[13px] text-(--muted)">
        {appt.coupon.promotionName}
        {saved > 0 ? t("couponBadge.discount", { amount: fmt.money(saved) }) : ""}
        {hint ? t("couponBadge.code", { code: hintLabel(hint) }) : ""}
      </span>
    </div>
  );
}
