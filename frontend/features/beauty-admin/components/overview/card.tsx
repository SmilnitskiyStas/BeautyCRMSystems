import type { ReactNode } from "react";

/** Тінь shadow-sm макета. */
export const SHADOW_SM = "shadow-[0_1px_2px_rgba(0,0,0,0.05)]";

/** Картка макета «Огляд»: bg white, rounded-xl, p-6 (space-lg), shadow-sm. */
export function OverviewCard({ children, className = "", as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" }) {
  return <Tag className={`min-w-0 rounded-xl bg-white p-4 sm:p-6 ${SHADOW_SM} ${className}`}>{children}</Tag>;
}
