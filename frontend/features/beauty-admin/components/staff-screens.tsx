"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/features/beauty-auth/components/auth-provider";
import { accessOf } from "@/features/beauty-auth/access";
import { canEditStaff, canSeeMyRevenue } from "@/features/beauty-auth/permissions";
import { MyRevenueCard } from "./my-revenue-card";
import { useErrorText } from "@/features/beauty-auth/use-error-text";
import { useFormat, useT } from "@/lib/i18n";
import {
  useAbsences,
  useCreateStaff,
  useInviteStaff,
  useLocations,
  useServices,
  useSetStaffSchedule,
  useSetStaffServices,
  useStaff,
  useStaffProfile,
  useUpcomingAppointmentsCount,
  useUpdateStaff,
} from "../hooks/use-beauty-admin";
import { addDaysIso, initials, todayIso } from "../format";
import { activeLinks } from "../staff-links";
import type { StaffLocation, StaffMember, WorkingHours } from "../types";
import { WEEKDAYS, defaultHours, hasWorkingDays, normalizeHours, validateHours } from "../working-hours";
import { AbsencesTab } from "./staff-absences";
import {
  CheckRow,
  ErrorBanner,
  InviteBox,
  InvitePanel,
  ServicesChecklist,
  SuccessBanner,
  TextField,
  WorkingHoursEditor,
  ERROR_TEXT,
  emailSchema,
} from "./staff-parts";
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  KeyValue,
  PrimaryButton,
  PageHeader,
  QueryState,
  RowLink,
  SecondaryButton,
  Tabs,
  TextLink,
} from "./ui";

const PHONE = /^\+?[\d\s()-]{7,20}$/;

// ---------- Створення працівника ----------

type FormErrors = Partial<Record<"name" | "phone" | "position" | "locations" | "email", string>>;

function CreateStaffPanel({ onClose }: { onClose: () => void }) {
  const t = useT("staff");
  const tc = useT("common");
  const errorText = useErrorText();
  const create = useCreateStaff();
  const invite = useInviteStaff();
  const locations = useLocations();
  const services = useServices();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [position, setPosition] = useState("");
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [hours, setHours] = useState<WorkingHours>(defaultHours);
  const [wantInvite, setWantInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [hoursInvalid, setHoursInvalid] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ member: StaffMember; token: string | null; inviteFailed: boolean } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: FormErrors = {};
    if (name.trim().length < 2 || name.trim().length > 100) next.name = t("profile.nameLength");
    if (phone.trim() && !PHONE.test(phone.trim())) next.phone = t("profile.badPhone");
    if (position.trim().length > 100) next.position = t("maxChars", { max: 100 });
    if (locationIds.length === 0) next.locations = t("create.pickLocation");
    if (wantInvite) {
      const p = emailSchema(t).safeParse(email);
      if (!p.success) next.email = p.error.issues[0]?.message;
    }
    const badHours = Object.keys(validateHours(hours, t)).length > 0;
    setErrors(next);
    setHoursInvalid(badHours);
    setServerError(null);
    if (Object.keys(next).length > 0 || badHours) return;

    try {
      const member = await create.mutateAsync({
        name,
        phone,
        position,
        locationIds,
        serviceIds,
        workingHours: normalizeHours(hours),
      });
      let token: string | null = null;
      let inviteFailed = false;
      if (wantInvite) {
        try {
          token = (await invite.mutateAsync({ id: member.id, email })).token;
        } catch {
          inviteFailed = true;
        }
      }
      setCreated({ member, token, inviteFailed });
    } catch (err) {
      setServerError(errorText.error(err, t("create.failed")));
    }
  }

  if (created) {
    return (
      <Card as="div" className="flex flex-col gap-4">
        <SuccessBanner>{t("create.created", { name: created.member.name })}</SuccessBanner>
        {created.token ? <InviteBox token={created.token} onClose={() => setCreated({ ...created, token: null })} /> : null}
        {created.inviteFailed ? (
          <ErrorBanner>{t("create.inviteFailed")}</ErrorBanner>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <PrimaryButton href={`/beauty/staff/${created.member.id}`}>{t("create.openProfile")}</PrimaryButton>
          <SecondaryButton onClick={onClose}>{t("create.done")}</SecondaryButton>
        </div>
      </Card>
    );
  }

  return (
    <Card as="div">
      <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-label={t("create.title")}>
        <h2 className="text-lg font-semibold">{t("create.title")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("profile.fullName")} required autoComplete="off" value={name} onChange={setName} error={errors.name} />
          <TextField label={t("profile.phone")} type="tel" autoComplete="off" value={phone} onChange={setPhone} error={errors.phone} hint={t("profile.optional")} />
          <TextField label={t("profile.position")} value={position} onChange={setPosition} error={errors.position} hint={t("profile.positionHint")} />
        </div>

        <fieldset className="m-0 flex flex-col gap-0.5 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">
            {t("profile.locations")}<span aria-hidden="true"> *</span>
          </legend>
          <QueryState isPending={locations.isPending} isError={locations.isError} onRetry={() => locations.refetch()}>
            {(locations.data ?? []).map((l) => (
              <CheckRow
                key={l.id}
                label={l.name}
                checked={locationIds.includes(l.id)}
                onChange={(on) => setLocationIds((cur) => (on ? [...cur, l.id] : cur.filter((x) => x !== l.id)))}
              />
            ))}
          </QueryState>
          {errors.locations ? <p className={ERROR_TEXT}>{errors.locations}</p> : null}
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">{t("create.servicesLegend")}</legend>
          <p className="mb-2 text-[13px] text-(--muted)">{t("create.servicesHint")}</p>
          <QueryState isPending={services.isPending} isError={services.isError} onRetry={() => services.refetch()}>
            <ServicesChecklist services={services.data ?? []} selected={serviceIds} onChange={setServiceIds} />
          </QueryState>
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">{t("create.scheduleLegend")}</legend>
          <WorkingHoursEditor value={hours} onChange={setHours} />
          {hoursInvalid ? <p role="alert" className={ERROR_TEXT}>{t("schedule.fix")}</p> : null}
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">{t("invite.accessTitle")}</legend>
          <CheckRow
            label={t("invite.submit")}
            hint={t("create.inviteHint")}
            checked={wantInvite}
            onChange={setWantInvite}
          />
          {wantInvite ? (
            <TextField label={t("invite.email")} type="email" autoComplete="off" required value={email} onChange={setEmail} error={errors.email} />
          ) : null}
        </fieldset>

        {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
        <div className="flex flex-wrap gap-2">
          <PrimaryButton type="submit" disabled={create.isPending || invite.isPending}>
            {create.isPending || invite.isPending ? t("creating") : t("create.submit")}
          </PrimaryButton>
          <SecondaryButton onClick={onClose}>{tc("actions.cancel")}</SecondaryButton>
        </div>
      </form>
    </Card>
  );
}

// ---------- Список ----------

function StaffCard({ m, absentType, pending }: { m: StaffMember; absentType: string | null; pending: number }) {
  const t = useT("staff");
  const shown = m.services.slice(0, 4).map((s) => s.name);
  const more = m.services.length - shown.length;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-5">
      <div className="flex items-center gap-3">
        <Avatar text={initials(m.name)} size={48} />
        <div className="flex min-w-0 flex-col">
          <RowLink href={`/beauty/staff/${m.id}`}>
            <span className="text-base font-semibold break-words">{m.name}</span>
          </RowLink>
          <span className="text-[13px] text-(--muted)">{m.position ?? t("profile.noPosition")}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {!m.isActive ? (
          <Badge tone="neutral">{t("status.inactive")}</Badge>
        ) : absentType ? (
          <Badge tone="wait">{t("status.absentToday", { type: absentType })}</Badge>
        ) : (
          <Badge tone="ok">{t("status.active")}</Badge>
        )}
        {pending > 0 ? <Badge tone="now">{t("status.pendingAbsences", { count: pending })}</Badge> : null}
      </div>
      <dl className="m-0 flex flex-col gap-1.5 text-sm">
        <div className="flex gap-2">
          <dt className="w-20 flex-none text-(--muted)">{t("profile.locations")}</dt>
          <dd className="m-0 min-w-0">{activeLinks(m).length ? activeLinks(m).map((l) => l.locationName).join(", ") : "—"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-20 flex-none text-(--muted)">{t("profile.services")}</dt>
          <dd className="m-0 min-w-0">{shown.length ? (more > 0 ? t("card.more", { names: shown.join(", "), count: more }) : shown.join(", ")) : t("card.notAssigned")}</dd>
        </div>
      </dl>
    </li>
  );
}

export function StaffListScreen() {
  const t = useT("staff");
  const fmt = useFormat();
  const { user } = useAuth();
  const router = useRouter();
  const isManager = accessOf(user).can("staff.access", "all");
  const staff = useStaff(isManager);
  const today = todayIso();
  const absences = useAbsences({ from: today, to: addDaysIso(today, 90) }, isManager);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!isManager) router.replace(user.specialistId ? `/beauty/staff/${user.specialistId}` : "/beauty/calendar");
  }, [isManager, router, user.specialistId]);

  if (!isManager) {
    return (
      <div role="status" className="text-sm text-(--muted)">
        {t("list.openingOwn")}
      </div>
    );
  }

  const absentToday = (id: string) =>
    absences.data?.find((a) => a.specialistId === id && a.status === "approved" && a.dateFrom <= today && a.dateTo >= today);
  const pendingFor = (id: string) => absences.data?.filter((a) => a.specialistId === id && a.status === "requested").length ?? 0;
  const sorted = [...(staff.data ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || fmt.collator().compare(a.name, b.name));

  return (
    <>
      <PageHeader
        title={t("list.title")}
        subtitle={t("list.subtitle")}
        actions={
          adding ? null : (
            <PrimaryButton aria-expanded={false} onClick={() => setAdding(true)}>
              {t("list.add")}
            </PrimaryButton>
          )
        }
      />
      {adding ? <CreateStaffPanel onClose={() => setAdding(false)} /> : null}
      <QueryState isPending={staff.isPending} isError={staff.isError} onRetry={() => staff.refetch()}>
        {sorted.length === 0 ? (
          <Card>
            <EmptyState>{t("list.empty")}</EmptyState>
          </Card>
        ) : (
          <ul className="m-0 grid list-none gap-4 p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))" }} aria-label={t("list.label")}>
            {sorted.map((m) => {
              const a = absentToday(m.id);
              return <StaffCard key={m.id} m={m} absentType={a ? t(`absenceType.${a.type}`) : null} pending={pendingFor(m.id)} />;
            })}
          </ul>
        )}
      </QueryState>
    </>
  );
}

// ---------- Профіль ----------

type Tab = "profile" | "svc" | "sch" | "abs";

function ProfileTab({ m, canEdit }: { m: StaffMember; canEdit: boolean }) {
  const t = useT("staff");
  const tc = useT("common");
  const errorText = useErrorText();
  const update = useUpdateStaff(m.id);
  const [name, setName] = useState(m.name);
  const [phone, setPhone] = useState(m.phone ?? "");
  const [position, setPosition] = useState(m.position ?? "");
  const [errors, setErrors] = useState<FormErrors>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const upcoming = useUpcomingAppointmentsCount(m.id, confirming);

  function validate(): boolean {
    const next: FormErrors = {};
    if (name.trim().length < 2 || name.trim().length > 100) next.name = t("profile.nameLength");
    if (phone.trim() && !PHONE.test(phone.trim())) next.phone = t("profile.badPhone");
    if (position.trim().length > 100) next.position = t("maxChars", { max: 100 });
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function save(e: FormEvent) {
    e.preventDefault();
    setSaved(null);
    if (!validate()) return;
    update.mutate({ name, phone, position, isActive: m.isActive }, { onSuccess: () => setSaved(t("profile.saved")) });
  }

  function setActive(isActive: boolean) {
    setSaved(null);
    update.mutate(
      { name: m.name, phone: m.phone ?? "", position: m.position ?? "", isActive },
      {
        onSuccess: () => {
          setConfirming(false);
          setSaved(isActive ? t("profile.restored") : t("profile.deactivated"));
        },
      },
    );
  }

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-2.5">
        <h2 className="text-lg font-semibold">{t("profile.title")}</h2>
        <KeyValue label={t("profile.name")} value={m.name} />
        <KeyValue label={t("profile.position")} value={m.position ?? "—"} />
        {m.phone ? <KeyValue label={t("profile.phone")} value={m.phone} /> : null}
        <KeyValue label={t("profile.locations")} value={activeLinks(m).map((l) => l.locationName).join(", ") || "—"} />
        <p className="text-[13px] text-(--muted)">{t("profile.readOnly")}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={save} noValidate className="flex flex-col gap-4" aria-label={t("profile.editLabel")}>
        <h2 className="text-lg font-semibold">{t("profile.title")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("profile.fullName")} required autoComplete="off" value={name} onChange={setName} error={errors.name} />
          <TextField label={t("profile.phone")} type="tel" autoComplete="off" value={phone} onChange={setPhone} error={errors.phone} />
          <TextField label={t("profile.position")} value={position} onChange={setPosition} error={errors.position} />
        </div>
        {update.isError ? <ErrorBanner>{errorText.error(update.error, t("profile.saveFailed"))}</ErrorBanner> : null}
        {saved ? <SuccessBanner>{saved}</SuccessBanner> : null}
        <div>
          <PrimaryButton type="submit" disabled={update.isPending}>
            {update.isPending ? t("saving") : tc("actions.save")}
          </PrimaryButton>
        </div>
      </form>

      <section className="flex flex-col gap-3 border-t border-(--line) pt-5" aria-labelledby="status-h">
        <h2 id="status-h" className="text-lg font-semibold">
          {t("profile.status")}
        </h2>
        {m.isActive ? (
          confirming ? (
            <div className="flex flex-col gap-3 rounded-xl bg-[#FFF1CC] p-4 text-[#5C3900]">
              <p className="text-sm">
                {t("deactivate.info")}
              </p>
              <p className="text-sm font-semibold">{t("deactivate.login")}</p>
              <div role="status" className="flex flex-col items-start gap-1 text-sm" data-testid="upcoming-info">
                {upcoming.isPending ? (
                  <span>{t("deactivate.counting")}</span>
                ) : upcoming.isError ? (
                  <span>{t("deactivate.countFailed")}</span>
                ) : upcoming.data > 0 ? (
                  <span>
                    {t.rich("deactivate.upcoming", { count: upcoming.data, b: (chunks) => <strong>{chunks}</strong> })}
                  </span>
                ) : (
                  <span>{t("deactivate.none")}</span>
                )}
                <TextLink href={`/beauty/calendar?specialist=${encodeURIComponent(m.id)}`}>{t("openCalendar")}</TextLink>
              </div>
              <div className="flex flex-wrap gap-2">
                <PrimaryButton disabled={update.isPending} onClick={() => setActive(false)}>
                  {t("deactivate.confirm")}
                </PrimaryButton>
                <SecondaryButton onClick={() => setConfirming(false)}>{t("deactivate.keep")}</SecondaryButton>
              </div>
            </div>
          ) : (
            <div>
              <SecondaryButton onClick={() => setConfirming(true)}>{t("deactivate.button")}</SecondaryButton>
            </div>
          )
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-(--muted)">{t("deactivate.inactive")}</p>
            <div>
              <PrimaryButton disabled={update.isPending} onClick={() => setActive(true)}>
                {t("deactivate.restore")}
              </PrimaryButton>
            </div>
          </div>
        )}
      </section>

      {m.isActive ? (
        <section className="border-t border-(--line) pt-5">
          <InvitePanel staffId={m.id} />
        </section>
      ) : null}
    </div>
  );
}

function ServicesTab({ m, canEdit }: { m: StaffMember; canEdit: boolean }) {
  const t = useT("staff");
  const errorText = useErrorText();
  const catalog = useServices();
  const save = useSetStaffServices(m.id);
  const [selected, setSelected] = useState<string[]>(() => m.services.map((s) => s.id));
  const [saved, setSaved] = useState(false);

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-2.5">
        <h2 className="text-lg font-semibold">{t("profile.services")}</h2>
        {m.services.length === 0 ? (
          <EmptyState>{t("services.none")}</EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {m.services.map((s) => (
              <li key={s.id}>{s.name}</li>
            ))}
          </ul>
        )}
        <p className="text-[13px] text-(--muted)">{t("services.readOnly")}</p>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      aria-label={t("services.formLabel")}
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        save.mutate(selected, { onSuccess: () => setSaved(true) });
      }}
    >
      <h2 className="text-lg font-semibold">{t("services.title")}</h2>
      <p className="text-sm text-(--muted)">{t("services.hint")}</p>
      <QueryState isPending={catalog.isPending} isError={catalog.isError} onRetry={() => catalog.refetch()}>
        <ServicesChecklist
          services={catalog.data ?? []}
          selected={selected}
          onChange={(ids) => {
            setSelected(ids);
            setSaved(false);
          }}
        />
      </QueryState>
      {save.isError ? <ErrorBanner>{errorText.error(save.error, t("services.saveFailed"))}</ErrorBanner> : null}
      {saved ? <SuccessBanner>{t("services.saved")}</SuccessBanner> : null}
      <div>
        <PrimaryButton type="submit" disabled={save.isPending || catalog.isPending}>
          {save.isPending ? t("saving") : t("services.save")}
        </PrimaryButton>
      </div>
    </form>
  );
}

function LocationSchedule({ staffId, loc }: { staffId: string; loc: StaffLocation }) {
  const t = useT("staff");
  const errorText = useErrorText();
  const save = useSetStaffSchedule(staffId);
  const [hours, setHours] = useState<WorkingHours>(() => structuredClone(loc.workingHours));
  const [invalid, setInvalid] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="flex flex-col gap-3"
      aria-label={t("schedule.formLabel", { name: loc.locationName })}
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const bad = Object.keys(validateHours(hours, t)).length > 0;
        setInvalid(bad);
        if (bad) return;
        save.mutate({ locationId: loc.locationId, workingHours: normalizeHours(hours) }, { onSuccess: () => setSaved(true) });
      }}
    >
      <h3 className="text-base font-semibold">{loc.locationName}</h3>
      <WorkingHoursEditor
        value={hours}
        onChange={(h) => {
          setHours(h);
          setSaved(false);
        }}
      />
      {!hasWorkingDays(hours) ? (
        <p className="text-[13px] text-(--muted)">{t("schedule.noWorkDays")}</p>
      ) : null}
      {invalid ? <p role="alert" className={ERROR_TEXT}>{t("schedule.fix")}</p> : null}
      {save.isError ? <ErrorBanner>{errorText.error(save.error, t("schedule.saveFailed"))}</ErrorBanner> : null}
      {saved ? <SuccessBanner>{t("schedule.saved")}</SuccessBanner> : null}
      <div>
        <PrimaryButton type="submit" disabled={save.isPending}>
          {save.isPending ? t("saving") : t("schedule.save")}
        </PrimaryButton>
      </div>
    </form>
  );
}

function ScheduleTab({ m, canEdit }: { m: StaffMember; canEdit: boolean }) {
  const t = useT("staff");
  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-lg font-semibold">{t("schedule.title")}</h2>
      {activeLinks(m).length === 0 ? <EmptyState>{t("schedule.noLocations")}</EmptyState> : null}
      {activeLinks(m).map((loc) =>
        canEdit ? (
          <LocationSchedule key={loc.locationId} staffId={m.id} loc={loc} />
        ) : (
          <section key={loc.locationId} className="flex flex-col gap-1">
            <h3 className="text-base font-semibold">{loc.locationName}</h3>
            <ul className="m-0 flex list-none flex-col p-0">
              {WEEKDAYS.map((d) => {
                const list = loc.workingHours[d.key] ?? [];
                return (
                  <li key={d.key} className="flex flex-wrap gap-3 border-t border-(--line) py-2.5 text-sm first:border-t-0">
                    <span className="w-28 font-semibold">{t(`weekday.${d.key}`)}</span>
                    <span className={list.length ? "" : "text-(--muted)"}>
                      {list.length ? list.map((i) => `${i.from}–${i.to}`).join(", ") : t("editor.dayOff")}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ),
      )}
    </div>
  );
}

export function StaffProfileScreen({ id }: { id: string }) {
  const t = useT("staff");
  const { user } = useAuth();
  const router = useRouter();
  const isManager = accessOf(user).can("staff.access", "all");
  const canEdit = canEditStaff(user);
  const isSelf = !isManager && user.specialistId === id;
  const [tab, setTab] = useState<Tab>("profile");
  const [absFormOpen, setAbsFormOpen] = useState(false);
  const q = useStaffProfile(id);
  const m = q.data;
  // Перехід зі сторінки закладу (§18.3): `?from=location&locationId=...` -> «← Заклад».
  const search = useSearchParams();
  const fromLocationId = search.get("from") === "location" ? search.get("locationId")?.trim() || null : null;

  // Specialist бачить лише власний профіль.
  const blocked = !isManager && !isSelf;
  useEffect(() => {
    if (blocked) router.replace(user.specialistId ? `/beauty/staff/${user.specialistId}` : "/beauty/calendar");
  }, [blocked, router, user.specialistId]);

  if (blocked) {
    return (
      <div role="status" className="text-sm text-(--muted)">
        {t("list.openingOwn")}
      </div>
    );
  }

  return (
    <>
      {isSelf && canSeeMyRevenue(user) ? <MyRevenueCard /> : null}
      {fromLocationId || isManager ? (
        <div className="flex flex-wrap gap-x-5">
          {fromLocationId ? <TextLink href={`/beauty/locations/${encodeURIComponent(fromLocationId)}`}>{t("back.location")}</TextLink> : null}
          {isManager ? <TextLink href="/beauty/staff">{t("back.all")}</TextLink> : null}
        </div>
      ) : null}
      <QueryState isPending={q.isPending} isError={q.isError} onRetry={() => q.refetch()}>
        {m === null ? (
          <Card>
            <p className="text-sm">{t("notFound")}</p>
          </Card>
        ) : m ? (
          <>
            <Card className="flex flex-wrap items-center gap-5 p-6">
              <span
                aria-hidden="true"
                className="beauty-display flex size-[72px] flex-none items-center justify-center rounded-full bg-[#EADCF2] text-2xl font-semibold text-[#4A2260]"
              >
                {initials(m.name)}
              </span>
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
                <h1 className="beauty-display text-[26px] font-semibold break-words">{m.name}</h1>
                <div className="text-sm text-(--muted)">{m.position ?? t("profile.noPosition")}</div>
                <div className="flex flex-wrap gap-1.5">
                  {m.isActive ? <Badge tone="ok">{t("status.active")}</Badge> : <Badge tone="neutral">{t("status.inactive")}</Badge>}
                  {activeLinks(m).map((l) => (
                    <Badge key={l.locationId} tone="vip" className="!text-xs">
                      {l.locationName}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <PrimaryButton href={isManager ? `/beauty/calendar?specialist=${encodeURIComponent(m.id)}` : "/beauty/calendar"}>
                  {t("openCalendar")}
                </PrimaryButton>
                {isSelf ? (
                  <SecondaryButton
                    onClick={() => {
                      setTab("abs");
                      setAbsFormOpen(true);
                    }}
                  >
                    {t("absence.report")}
                  </SecondaryButton>
                ) : null}
              </div>
            </Card>

            <Card className="flex flex-col gap-5">
              <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "profile", label: t("profile.title") },
                  { id: "svc", label: t("profile.services") },
                  { id: "sch", label: t("tabs.schedule") },
                  { id: "abs", label: t("absence.title") },
                ]}
              />
              {tab === "profile" ? <ProfileTab m={m} canEdit={canEdit} /> : null}
              {tab === "svc" ? <ServicesTab m={m} canEdit={canEdit} /> : null}
              {tab === "sch" ? <ScheduleTab m={m} canEdit={canEdit} /> : null}
              {tab === "abs" ? (
                <AbsencesTab member={m} isManager={canEdit} isSelf={isSelf} formOpen={absFormOpen} onFormOpenChange={setAbsFormOpen} />
              ) : null}
            </Card>
          </>
        ) : null}
      </QueryState>
    </>
  );
}
