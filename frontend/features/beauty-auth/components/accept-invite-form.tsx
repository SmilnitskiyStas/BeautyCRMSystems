"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";
import { useT, type Translator } from "@/lib/i18n";
import { BeautyApiError, readApiError } from "../errors";
import { useErrorText } from "../use-error-text";
import { AuthCard, FormAlert, SubmitButton, TextField } from "./auth-card";
import { PrimaryButton } from "@/features/beauty-admin/components/ui";

const MIN_PASSWORD = 12;

const makeSchema = (t: Translator<"auth">) =>
  z
    .object({
      fullName: z.string().trim().min(1, t("validation.nameRequired")).max(200, t("validation.maxChars", { max: 200 })),
      password: z
        .string()
        .min(MIN_PASSWORD, t("validation.minChars", { min: MIN_PASSWORD }))
        .max(128, t("validation.maxChars", { max: 128 }))
        .regex(/\p{L}/u, t("validation.letters"))
        .regex(/\d/, t("validation.digits")),
      confirm: z.string(),
    })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: t("validation.mismatch") });

type Errors = Partial<Record<"fullName" | "password" | "confirm", string>>;

export function AcceptInviteForm({ token }: { token: string }) {
  const t = useT("auth");
  const errorText = useErrorText();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const parsed = makeSchema(t).safeParse({
      fullName: fd.get("fullName"),
      password: fd.get("password"),
      confirm: fd.get("confirm"),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Errors;
        next[key] ??= issue.message;
      }
      setErrors(next);
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    try {
      let res: Response;
      try {
        res = await fetch("/api/session/invite", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, fullName: parsed.data.fullName, password: parsed.data.password }),
        });
      } catch {
        throw new BeautyApiError(0, "api_unreachable", "network");
      }
      if (!res.ok) throw await readApiError(res);
      setDone(true);
    } catch (err) {
      setFormError(errorText.error(err, t("invite.failed")));
      setPending(false);
    }
  }

  if (done) {
    return (
      <AuthCard title={t("invite.doneTitle")} subtitle={t("invite.doneSubtitle")}>
        <PrimaryButton href="/login">{t("invite.toLogin")}</PrimaryButton>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("invite.title")} subtitle={t("invite.subtitle")}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <TextField id="fullName" name="fullName" label={t("fields.fullName")} autoComplete="name" required error={errors.fullName} />
        <TextField
          id="password"
          name="password"
          type="password"
          label={t("fields.password")}
          hint={t("invite.passwordHint", { min: MIN_PASSWORD })}
          autoComplete="new-password"
          required
          error={errors.password}
        />
        <TextField
          id="confirm"
          name="confirm"
          type="password"
          label={t("fields.confirmPassword")}
          autoComplete="new-password"
          required
          error={errors.confirm}
        />
        <SubmitButton pending={pending} pendingText={t("reset.submitting")}>
          {t("invite.submit")}
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
