"use client";

import { SecondaryButton } from "@/features/beauty-admin/components/ui";

export default function BeautyError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-6 text-sm">
      <span>Щось пішло не так. Спробуйте ще раз.</span>
      <SecondaryButton onClick={reset}>Спробувати ще раз</SecondaryButton>
    </div>
  );
}
