"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useT } from "@/lib/i18n";
import { BeautyApiError } from "../errors";
import { useErrorText } from "../use-error-text";
import { MAX_PASSWORD, MIN_PASSWORD, takeTokenFromHash } from "../owner-invite";
import { resetPassword } from "../session";
import { AuthCard, FormAlert, SubmitButton, TextField } from "./auth-card";
import { PrimaryButton } from "@/features/beauty-admin/components/ui";

type Phase = "loading" | "ready" | "invalid" | "done";

/**
 * `/reset-password#t=…` (§31.7.2, §31.11). Токен читається з фрагмента один раз, одразу прибирається з адреси
 * (`history.replaceState`) і живе лише в ref. Після успіху автоматичного входу немає.
 */
export function ResetPasswordForm() {
  const t = useT("auth");
  const errorText = useErrorText();
  const tokenRef = useRef<string | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("loading");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (tokenRef.current === undefined) tokenRef.current = takeTokenFromHash();
    const id = setTimeout(() => setPhase(tokenRef.current ? "ready" : "invalid"), 0);
    return () => clearTimeout(id);
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirm") ?? "");
    const next: typeof errors = {};
    if (password.length < MIN_PASSWORD) next.password = t("validation.minChars", { min: MIN_PASSWORD });
    else if (password.length > MAX_PASSWORD) next.password = t("validation.maxChars", { max: MAX_PASSWORD });
    if (confirm !== password) next.confirm = t("validation.mismatch");
    setErrors(next);
    setFormError(null);
    if (next.password || next.confirm) return;
    const token = tokenRef.current;
    if (!token) return setPhase("invalid");

    setPending(true);
    try {
      await resetPassword({ token, password });
      tokenRef.current = null;
      setPhase("done");
    } catch (err) {
      setPending(false);
      if (err instanceof BeautyApiError && err.code === "reset_invalid") {
        tokenRef.current = null;
        return setPhase("invalid");
      }
      if (err instanceof BeautyApiError && err.code === "weak_password") return setErrors({ password: errorText.error(err) });
      setFormError(errorText.error(err, t("reset.failed")));
    }
  }

  if (phase === "loading") {
    return (
      <AuthCard title={t("reset.title")}>
        <p role="status" className="text-sm text-(--muted)">
          {t("reset.checking")}
        </p>
      </AuthCard>
    );
  }
  if (phase === "invalid") {
    return (
      <AuthCard title={t("reset.invalidTitle")}>
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-sm text-(--muted)">
            {errorText.error(new BeautyApiError(410, "reset_invalid", ""))}
          </p>
          <PrimaryButton href="/forgot-password">{t("reset.requestNew")}</PrimaryButton>
        </div>
      </AuthCard>
    );
  }
  if (phase === "done") {
    return (
      <AuthCard title={t("reset.doneTitle")}>
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm text-(--muted)">
            {t("reset.doneBody")}
          </p>
          <PrimaryButton href="/login">{t("reset.toLogin")}</PrimaryButton>
        </div>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("reset.title")} subtitle={t("reset.subtitle", { min: MIN_PASSWORD, max: MAX_PASSWORD })}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div aria-live="assertive">{formError ? <FormAlert>{formError}</FormAlert> : null}</div>
        <TextField id="password" name="password" type="password" label={t("fields.password")} autoComplete="new-password" required error={errors.password} />
        <TextField id="confirm" name="confirm" type="password" label={t("fields.confirmPassword")} autoComplete="new-password" required error={errors.confirm} />
        <SubmitButton pending={pending} pendingText={t("reset.submitting")}>
          {t("reset.submit")}
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
