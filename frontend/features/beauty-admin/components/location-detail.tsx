"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useT } from "@/lib/i18n";
import { accessOf } from "@/features/beauty-auth/access";
import { canEditLocations, canEditStaff } from "@/features/beauty-auth/permissions";
import { useLocations, useManagedLocations, useSetLocationWorkingHours, useStaff } from "../hooks/use-beauty-admin";
import { closedWeekdaysLabel, mapUrl, staffOfLocation } from "../location-hours";
import type { BeautyLocation, OutsideHoursConflict, WorkingHours } from "../types";
import { defaultHours, normalizeHours, summarizeHours, validateHours, WEEKDAYS } from "../working-hours";
import { ClosedDaysConflictDialog, ClosedDaysSection } from "./closed-days";
import { LocationForm } from "./location-form";
import { LocationInviteLink } from "./location-invite-link";
import { LocationAvatar, LocationLogoBlock } from "./location-logo";
import { CheckRow, ERROR_TEXT, ErrorBanner, SuccessBanner, WorkingHoursEditor } from "./staff-parts";
import { Badge, Card, EmptyState, PrimaryButton, QueryState, SecondaryButton, TextLink } from "./ui";

/** Бекенд просить підтвердження: нові години залишають активні записи поза робочим часом (§18.1). */
const isOutsideHoursConfirm = (e: unknown): e is BeautyApiError =>
  e instanceof BeautyApiError && e.status === 409 && e.code === "has_appointments_outside_hours";

const sameHours = (a: WorkingHours | null, b: WorkingHours | null) =>
  a === null || b === null ? a === b : JSON.stringify(normalizeHours(a)) === JSON.stringify(normalizeHours(b));

/** Посилання «Відкрити на карті» - лише для непорожньої адреси; безпечне відкриття в новій вкладці. */
export function MapLink({ address }: { address: string | null | undefined }) {
  const t = useT("locations");
  const href = mapUrl(address);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center text-sm font-semibold text-(--accent) underline"
    >
      {t("detail.openMap")}
    </a>
  );
}

function ReadOnlyRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-28 flex-none text-(--muted)">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  );
}

function BasicSection({ location, canEdit }: { location: BeautyLocation; canEdit: boolean }) {
  const t = useT("locations");
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("detail.basic")}</h2>
      {canEdit ? (
        <LocationForm key={location.id} location={location} />
      ) : (
        <dl className="m-0 flex flex-col gap-1.5 text-sm">
          <ReadOnlyRow label={t("fields.name")}>{location.name}</ReadOnlyRow>
          <ReadOnlyRow label={t("fields.address")}>{location.address || "—"}</ReadOnlyRow>
          <ReadOnlyRow label={t("fields.phone")}>{location.phone || "—"}</ReadOnlyRow>
          <ReadOnlyRow label={t("fields.timezone")}>{location.timezone}</ReadOnlyRow>
          <ReadOnlyRow label={t("fields.currency")}>{t(`currency.${location.currency}`)}</ReadOnlyRow>
          <ReadOnlyRow label={t("fields.status")}>{location.isActive !== false ? t("status.active") : t("status.inactive")}</ReadOnlyRow>
        </dl>
      )}
      <LocationLogoBlock location={location} canEdit={canEdit} />
      <div>
        <MapLink address={location.address} />
      </div>
    </Card>
  );
}

function HoursReadOnly({ hours }: { hours: WorkingHours | null | undefined }) {
  const t = useT("locations");
  const ts = useT("staff");
  if (hours == null) return <p className="text-sm text-(--muted)">{t("hours.notSetInfo")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col p-0" aria-label={t("hours.label")}>
      {WEEKDAYS.map((d) => {
        const list = hours[d.key] ?? [];
        return (
          <li key={d.key} className="flex flex-wrap gap-3 border-t border-(--line) py-2.5 text-sm first:border-t-0">
            <span className="w-28 font-semibold">{ts(`weekday.${d.key}`)}</span>
            <span className={list.length ? "" : "text-(--muted)"}>
              {list.length ? list.map((i) => `${i.from}–${i.to}`).join(", ") : t("closed.dayOff")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function HoursEditorSection({ location }: { location: BeautyLocation }) {
  const t = useT("locations");
  const ts = useT("staff");
  const errorText = useErrorText();
  const save = useSetLocationWorkingHours(location.id);
  const saved = location.workingHours ?? null;
  const [enabled, setEnabled] = useState(saved !== null);
  const [hours, setHours] = useState<WorkingHours>(() => (saved ? structuredClone(saved) : defaultHours()));
  const [invalid, setInvalid] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<OutsideHoursConflict[] | null>(null);

  const draft: WorkingHours | null = enabled ? hours : null;
  const dirty = !sameHours(draft, saved);

  async function apply(confirm: boolean) {
    setError(null);
    setNotice(null);
    if (draft && Object.keys(validateHours(draft, ts)).length > 0) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    try {
      await save.mutateAsync({ workingHours: draft ? normalizeHours(draft) : null, confirm });
      setConflicts(null);
      setNotice(t("hours.saved"));
    } catch (e) {
      if (isOutsideHoursConfirm(e)) setConflicts(e.conflicts ?? []);
      else {
        setConflicts(null);
        setError(errorText.error(e, t("hours.saveFailed")));
      }
    }
  }

  function reset() {
    setEnabled(saved !== null);
    setHours(saved ? structuredClone(saved) : defaultHours());
    setConflicts(null);
    setInvalid(false);
    setError(null);
  }

  const touch = () => {
    setNotice(null);
    setError(null);
  };

  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      aria-label={t("hours.label")}
      onSubmit={(e) => {
        e.preventDefault();
        void apply(false);
      }}
    >
      <CheckRow
        label={t("hours.enable")}
        hint={t("hours.enableHint")}
        checked={enabled}
        onChange={(on) => {
          touch();
          setEnabled(on);
          setConflicts(null);
        }}
      />
      {enabled ? (
        <WorkingHoursEditor
          value={hours}
          hint={t("hours.editorHint")}
          onChange={(h) => {
            touch();
            setHours(h);
            setConflicts(null);
          }}
        />
      ) : null}
      {invalid ? (
        <p role="alert" className={ERROR_TEXT}>
          {t("hours.fix")}
        </p>
      ) : null}
      {conflicts ? (
        <ClosedDaysConflictDialog
          conflicts={conflicts}
          timezone={location.timezone}
          busy={save.isPending}
          description={t("hours.conflictDescription")}
          confirmLabel={t("hours.conflictConfirm")}
          listLabel={t("hours.conflictList")}
          onConfirm={() => void apply(true)}
          onCancel={reset}
        />
      ) : null}
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {notice ? <SuccessBanner>{notice}</SuccessBanner> : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" disabled={!dirty || save.isPending}>
          {save.isPending && !conflicts ? t("saving") : t("hours.save")}
        </PrimaryButton>
        {dirty ? <SecondaryButton onClick={reset}>{t("discardChanges")}</SecondaryButton> : null}
      </div>
    </form>
  );
}

function HoursSection({ location, canEdit }: { location: BeautyLocation; canEdit: boolean }) {
  const t = useT("locations");
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("detail.hours")}</h2>
      {canEdit ? <HoursEditorSection key={location.id} location={location} /> : <HoursReadOnly hours={location.workingHours} />}
    </Card>
  );
}

function ClosedSection({ location, canEdit, showReason }: { location: BeautyLocation; canEdit: boolean; showReason: boolean }) {
  const t = useT("locations");
  const ts = useT("staff");
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("detail.closed")}</h2>
      <p className="text-sm text-(--muted)">{closedWeekdaysLabel(location.closedWeekdays, ts)}</p>
      <ClosedDaysSection location={location} canEdit={canEdit} showReason={showReason} className="" />
    </Card>
  );
}

function StaffSection({ location, canManage, selfId }: { location: BeautyLocation; canManage: boolean; selfId: string | null }) {
  const t = useT("locations");
  const ts = useT("staff");
  const q = useStaff();
  const rows = staffOfLocation(q.data ?? [], location.id);
  const manager = canManage;
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("staff.title")}</h2>
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {rows.length === 0 ? (
          <EmptyState>{t("staff.empty")}</EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("staff.title")}>
            {rows.map(({ member: m, workingHours }) => {
              const href = `/beauty/staff/${encodeURIComponent(m.id)}?from=location&locationId=${encodeURIComponent(location.id)}`;
              const linkable = manager || m.id === selfId;
              return (
                <li key={m.id} className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-(--page) px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{m.name}</div>
                      <div className="text-(--muted)">{m.position ?? t("staff.noPosition")}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {m.isActive ? <Badge tone="ok">{t("status.active")}</Badge> : <Badge tone="neutral">{t("status.inactive")}</Badge>}
                      {linkable ? (
                        <Link
                          href={href}
                          aria-label={t("staff.profileAria", { name: m.name })}
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-(--accent) underline"
                        >
                          {t("staff.profile")}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  <div className="break-words">
                    <span className="text-(--muted)">{t("staff.schedule")} </span>
                    {summarizeHours(workingHours, ts)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function LocationDetailScreen({ id }: { id: string }) {
  const t = useT("locations");
  const { user } = useAuth();
  const isManager = accessOf(user).can("locations.access", "all");
  const canEdit = canEditLocations(user);
  // Керівники бачать і неактивні заклади; specialist - довідник активних (§16).
  const managed = useManagedLocations(isManager);
  const active = useLocations(!isManager);
  const q = isManager ? managed : active;
  const location = q.data?.find((l) => l.id === id);

  return (
    <>
      {isManager ? <TextLink href="/beauty/locations">{t("back")}</TextLink> : null}
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {!location ? (
          <Card>
            <p className="text-sm">{t("detail.notFound")}</p>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <LocationAvatar location={location} size={48} />
              <h1 className="beauty-display min-w-0 text-[26px] font-semibold break-words">{location.name}</h1>
              {location.isActive !== false ? <Badge tone="ok">{t("status.active")}</Badge> : <Badge tone="neutral">{t("status.inactive")}</Badge>}
            </div>
            {!canEdit ? <p className="text-sm text-(--muted)">{t("detail.readOnly")}</p> : null}
            <BasicSection location={location} canEdit={canEdit} />
            <LocationInviteLink location={location} />
            <HoursSection location={location} canEdit={canEdit} />
            <ClosedSection location={location} canEdit={canEdit} showReason={canEdit} />
            <StaffSection location={location} canManage={canEditStaff(user)} selfId={user.specialistId ?? null} />
          </>
        )}
      </QueryState>
    </>
  );
}
