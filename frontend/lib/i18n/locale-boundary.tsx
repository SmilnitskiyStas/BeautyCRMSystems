import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { LOCALE_COOKIE, negotiateLocale } from "./config";
import { getMessages } from "./messages";
import { I18nProvider } from "./provider";

/**
 * Async server component: cookie -> Accept-Language -> uk. ЗАВЖДИ всередині `<Suspense>`:
 * `cookies()` динамічний при `cacheComponents`. Клієнту йдуть лише словники активної локалі.
 */
export async function LocaleBoundary({ children, className }: { children: ReactNode; className?: string }) {
  const [c, h] = [await cookies(), await headers()];
  const locale = negotiateLocale(c.get(LOCALE_COOKIE)?.value, h.get("accept-language"));
  return (
    <I18nProvider locale={locale} messages={getMessages(locale)}>
      <div lang={locale} className={className}>
        {children}
      </div>
    </I18nProvider>
  );
}
