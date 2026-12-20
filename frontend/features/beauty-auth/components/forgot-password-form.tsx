"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { useT, type Translator } from "@/lib/i18n";
import { BeautyApiError } from "../errors";
import { useErrorText } from "../use-error-text";
import { requestPasswordReset } from "../session";
import { AuthCard, FormAlert, SubmitButton, TextField } from "./auth-card";

const makeEmailSchema = (t: Translator<"auth">) =>
  z.email(t("validation.email")).max(320, t("validation.maxChars", { max: 320 }));

/** `/forgot-password` (§31.7.1): відповідь однакова для будь-якої пошти, існування акаунта не розкриваємо. */
export function ForgotPasswordForm() {
  const t = useT("auth");
  const errorText = useErrorText();
  const [pending, setPending] = useState(false);
  const [emailError, setEmailError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = makeEmailSchema(t).safeParse(String(new FormData(e.currentTarget).get("email") ?? "").trim());
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message);
      setFormError(null);
      return;
    }
    setEmailError(undefined);
    setFormError(null);
    setPending(true);
    try {
      await requestPasswordReset(parsed.data);
      setDone(true);
    } catch (err) {
      setPending(false);
      if (err instanceof BeautyApiError && err.status === 429 && err.retryAfterSeconds) {
        return setFormError(t("forgot.rateLimitedWait", { wait: errorText.retryWait(err.retryAfterSeconds) }));
      }
      if (err instanceof BeautyApiError && err.code === "invalid_email") return setEmailError(errorText.auth(err));
      setFormError(errorText.auth(err, t("forgot.failed")));
    }
  }

  if (done) {
    return (
      <AuthCard title={t("forgot.sentTitle")}>
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm text-(--muted)">
            {t("forgot.sentBody")}
          </p>
          <Link href="/login" className="inline-flex min-h-11 items-center justify-center text-sm font-semibold text-(--accent)">
            {t("forgot.backToLogin")}
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("forgot.title")} subtitle={t("forgot.subtitle")}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div aria-live="assertive">{formError ? <FormAlert>{formError}</FormAlert> : null}</div>
        <TextField id="email" name="email" type="email" label={t("fields.email")} autoComplete="username" required error={emailError} />
        <SubmitButton pending={pending} pendingText={t("forgot.submitting")}>
          {t("forgot.submit")}
        </SubmitButton>
        <Link href="/login" className="inline-flex min-h-11 items-center justify-center text-sm font-semibold text-(--accent)">
          {t("forgot.back")}
        </Link>
      </form>
    </AuthCard>
  );
}
