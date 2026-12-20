"use client";

import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import {
  describeAuthError,
  describeChannelError,
  describeError,
  describeFeedbackError,
  describeResolveError,
  describeRetryWait,
  describeSyncCommandsError,
  type ErrorText,
} from "./errors";

/** Переклад дескрипторів помилок (`errors.ts`) під активну локаль. `fallback` - уже перекладений текст викликача. */
export function useErrorText() {
  const t = useT("errors");
  return useMemo(() => {
    const text = (d: ErrorText) => t(d.key, d.values);
    const orFallback = (d: ErrorText | null, fallback?: string) => (d ? text(d) : (fallback ?? t("generic")));
    return {
      text,
      error: (e: unknown, fallback?: string) => orFallback(describeError(e), fallback),
      auth: (e: unknown, fallback?: string) => orFallback(describeAuthError(e), fallback),
      channel: (e: unknown, fallback?: string) => orFallback(describeChannelError(e), fallback),
      syncCommands: (e: unknown) => text(describeSyncCommandsError(e)),
      feedback: (e: unknown) => text(describeFeedbackError(e, (s) => text(describeRetryWait(s)))),
      resolve: (e: unknown) => text(describeResolveError(e)),
      retryWait: (seconds: number) => text(describeRetryWait(seconds)),
    };
  }, [t]);
}
