import type { Metadata } from "next";
import { Onest, Unbounded } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { LanguageSwitcher } from "@/lib/i18n";
import { LocaleBoundary } from "@/lib/i18n/locale-boundary";
import "../(dashboard)/beauty/beauty.css";

const onest = Onest({ subsets: ["latin", "cyrillic"], variable: "--font-onest", display: "swap" });
const unbounded = Unbounded({ subsets: ["latin", "cyrillic"], variable: "--font-unbounded", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Вхід", template: "%s · Beauty CRM" },
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: ReactNode }) {
  const className = `beauty-admin ${onest.variable} ${unbounded.variable} min-h-screen`;
  return (
    <Suspense fallback={<div className={className} aria-busy="true" />}>
      <LocaleBoundary className={className}>
        <div className="absolute top-3 right-4 z-10">
          <LanguageSwitcher />
        </div>
        {children}
      </LocaleBoundary>
    </Suspense>
  );
}
