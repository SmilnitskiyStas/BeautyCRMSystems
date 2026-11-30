import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LocationLinkInvalid } from "@/features/beauty-booking/components/LocationLanding";
import { normalizePublicCode, resolveLocationCode } from "@/lib/applinks/location-code";

async function Content({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return <LocationLinkInvalid />;
  }
  const code = normalizePublicCode(decoded);
  if (!code) return <LocationLinkInvalid />;
  const result = await resolveLocationCode(code);
  if (result.status === "not_found") return <LocationLinkInvalid />;
  if (result.status === "error") return <LocationLinkInvalid temporary />;
  // Адмінка не знає slug бізнесу, лише публічний код закладу: тут його перетворюємо на веб-запис `/book/{slug}`.
  redirect(`/book/${encodeURIComponent(result.location.tenantSlug)}`);
}

/** Веб-запис за кодом закладу: `/l/{publicCode}/book` (кнопка «Новий запис» в адмінці). */
export default function LocationBookRedirectPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<div role="status" className="p-5 text-sm">Завантаження…</div>}>
      <Content params={params} />
    </Suspense>
  );
}
