import type { Metadata } from "next";
import { Inter, Onest } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/features/beauty-admin/components/admin-shell";
import { LocaleBoundary } from "@/lib/i18n/locale-boundary";
import "./beauty.css";

const onest = Onest({ subsets: ["latin", "cyrillic"], variable: "--font-onest", display: "swap" });
const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Beauty CRM", template: "%s · Beauty CRM" },
  robots: { index: false, follow: false },
};

export default function BeautyLayout({ children }: { children: ReactNode }) {
  const className = `beauty-admin ${onest.variable} ${inter.variable} min-h-screen`;
  return (
    <Suspense fallback={<div className={className} aria-busy="true" />}>
      <LocaleBoundary className={className}>
        <AdminShell>{children}</AdminShell>
      </LocaleBoundary>
    </Suspense>
  );
}
