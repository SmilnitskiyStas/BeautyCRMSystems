import { createFormatter, type Formatter } from "@/lib/i18n/format";
import type { Translator } from "@/lib/i18n/types";
import { ukT } from "@/lib/i18n/uk";
import { durationLabel } from "../format";

/** Мова й формати для чистої логіки аналітики (ADR-030 §2.6); компоненти передають `useAnalyticsText()`. */
export interface AnalyticsText {
  t: Translator<"analytics">;
  fmt: Formatter;
  duration: (minutes: number) => string;
}

export const UK_ANALYTICS: AnalyticsText = { t: ukT("analytics"), fmt: createFormatter({ locale: "uk" }), duration: durationLabel };
