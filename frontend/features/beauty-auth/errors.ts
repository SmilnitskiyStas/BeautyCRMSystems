import ukErrors from "@/messages/uk/errors.json";
import type { KeyOf } from "@/lib/i18n/types";

/** Запис, який блокує зміну (`conflicts[]` у 409, §17): без клієнтських даних. */
export interface ApiConflict {
  appointmentId: string;
  /** ISO зі зсувом/Z (backend) або локальний `YYYY-MM-DDTHH:mm` (mock). */
  startsAt: string;
  serviceName: string;
  specialistName?: string;
}

/** Помилка API: `{ code, message }` (контракт §9/§10) + HTTP-статус; для 409 §17 - ще `conflicts[]`. */
export class BeautyApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
    public readonly conflicts?: ApiConflict[],
    /** 409 key_affects_other_roles (§20.5): сценарії, яких торкнеться зміна ключа. */
    public readonly affectedRoles?: string[],
    /** 409 task_already_closed (§22.6.3): поточний стан задачі дзвінка. Лише для UI-оновлення рядка. */
    public readonly task?: unknown,
    /** 403 forbidden_role (§30.5 п.8): ключ права, якого бракує. Відсутній для рангу/owner-only (перечитування `me` не потрібне). */
    public readonly permission?: string,
    /** Розібране JSON-тіло помилки (§30.11: `currentVersion`, `permissions[]`, `violations[]`...). Без ПІІ. */
    public readonly body?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "BeautyApiError";
  }
}

/**
 * Тексти помилок живуть у `messages/{uk,pl}/errors.json` (ADR-030). Чиста логіка повертає дескриптор `ErrorText`
 * (ключ + параметри); UI перекладає його через `useErrorText()`. `humanize*` лишаються синхронними обгортками
 * з українським текстом для екранів, які ще не мігрували на `useT`.
 */
export type ErrorKey = KeyOf<"errors">;
export interface ErrorText {
  key: ErrorKey;
  values?: Record<string, string | number>;
}

const GENERIC: ErrorText = { key: "generic" };
const has = (group: object, k: string) => Object.prototype.hasOwnProperty.call(group, k);

/** Українське джерело (`messages/uk`): для `humanize*` без React. */
export function errorText({ key, values }: ErrorText): string {
  let node: unknown = ukErrors;
  for (const part of key.split(".")) node = (node as Record<string, unknown>)[part];
  return String(node).replace(/\{(\w+)\}/g, (m, name: string) => (values && name in values ? String(values[name]) : m));
}

/** Збіг за кодом/статусом; `null` - тексту немає, викликач бере власний fallback. */
export function describeError(e: unknown): ErrorText | null {
  if (e instanceof BeautyApiError) {
    if (e.code === "currency_mismatch") {
      const currency = e.body?.networkCurrency;
      return { key: "code.currency_mismatch", values: { networkCurrency: typeof currency === "string" ? currency : "—" } };
    }
    if (has(ukErrors.code, e.code)) return { key: `code.${e.code}` as ErrorKey };
    if (has(ukErrors.http, String(e.status))) return { key: `http.${e.status}` as ErrorKey };
    return e.status >= 500 ? { key: "serverError" } : null;
  }
  if (e instanceof TypeError) return { key: "code.api_unreachable" };
  return null;
}

/** Тексти екранів входу/вибору/скидання пароля (§31.11): `rate_limited` тут має власне формулювання. */
export function describeAuthError(e: unknown): ErrorText | null {
  if (e instanceof BeautyApiError && e.code === "rate_limited") return { key: "authRateLimited" };
  return describeError(e);
}

/** Тексти підключення/відключення каналу (§36.3): `provider_unavailable` тут про месенджер, а не про ШІ. */
export function describeChannelError(e: unknown): ErrorText | null {
  if (e instanceof BeautyApiError && has(ukErrors.channel, e.code)) return { key: `channel.${e.code}` as ErrorKey };
  return describeError(e);
}

/** Тексти для «Оновити меню команд бота» (§23.4): коди `channel_unsupported` / `telegram_unavailable` тут означають інше, ніж у відповіді клієнту. */
export function describeSyncCommandsError(e: unknown): ErrorText {
  if (e instanceof BeautyApiError) {
    if (has(ukErrors.syncCommands, e.code)) return { key: `syncCommands.${e.code}` as ErrorKey };
    if (e.status === 404) return { key: "syncCommands.channel_not_found" };
    if (e.status === 502) return { key: "syncCommands.telegram_unavailable" };
  }
  return describeError(e) ?? { key: "syncCommandsFailed" };
}

/** Людський час очікування за `Retry-After` (секунди) для 429. */
export function describeRetryWait(seconds: number): ErrorText {
  if (seconds < 60) return { key: "retryWait.lessThanMinute" };
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return { key: "retryWait.minutes", values: { minutes } };
  const hours = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? { key: "retryWait.hours", values: { hours } } : { key: "retryWait.hoursMinutes", values: { hours, minutes: m } };
}

/** Тексти форми «Звернення до розробників» (§27.9): коди `invalid_type` тощо тут мають власний зміст. `wait` - уже перекладений час. */
export function describeFeedbackError(e: unknown, wait?: (seconds: number) => string): ErrorText {
  if (e instanceof BeautyApiError) {
    if (e.status === 429) {
      return e.retryAfterSeconds
        ? { key: "feedbackRateLimitedWait", values: { wait: (wait ?? ((s) => errorText(describeRetryWait(s))))(e.retryAfterSeconds) } }
        : { key: "feedbackRateLimited" };
    }
    if ((e.status === 403 || e.status === 422) && has(ukErrors.feedback, e.code)) return { key: `feedback.${e.code}` as ErrorKey };
    if (e.status === 422) return { key: "feedbackInvalidData" };
  }
  return describeError(e) ?? { key: "feedbackFailed" };
}

/** Тексти для «Опрацьовано» (§22.6.5): серверний message не показуємо. */
export function describeResolveError(e: unknown): ErrorText {
  if (e instanceof BeautyApiError) {
    if (e.status === 403) return { key: "resolveForbidden" };
    if (e.status === 404) return { key: "resolveNotFound" };
    if (e.status === 409) return { key: "resolveConflict" };
    if (e.status === 429) return { key: "resolveRateLimited" };
  }
  return describeError(e) ?? { key: "resolveFailed" };
}

export const humanizeSyncCommandsError = (e: unknown): string => errorText(describeSyncCommandsError(e));
export const humanizeFeedbackError = (e: unknown): string => errorText(describeFeedbackError(e));
export const humanizeResolveError = (e: unknown): string => errorText(describeResolveError(e));

export function humanizeError(e: unknown, fallback = errorText(GENERIC)): string {
  const d = describeError(e);
  return d ? errorText(d) : fallback;
}

export function humanizeAuthError(e: unknown, fallback?: string): string {
  const d = describeAuthError(e);
  return d ? errorText(d) : (fallback ?? errorText(GENERIC));
}

function parseConflict(raw: unknown): ApiConflict[] {
  if (!raw || typeof raw !== "object") return [];
  const c = raw as Record<string, unknown>;
  if (typeof c.appointmentId !== "string" || typeof c.startsAt !== "string") return [];
  return [
    {
      appointmentId: c.appointmentId,
      startsAt: c.startsAt,
      serviceName: typeof c.serviceName === "string" ? c.serviceName : "",
      ...(typeof c.specialistName === "string" && c.specialistName ? { specialistName: c.specialistName } : {}),
    },
  ];
}

/** Розбір тіла помилки `{code,message}`; безпечний до не-JSON відповіді. */
export async function readApiError(res: Response): Promise<BeautyApiError> {
  let code = "";
  let message = res.statusText;
  let conflicts: ApiConflict[] | undefined;
  let affectedRoles: string[] | undefined;
  let task: unknown;
  let permission: string | undefined;
  let parsed: Record<string, unknown> | undefined;
  try {
    const body = (await res.json()) as { code?: unknown; message?: unknown; conflicts?: unknown; affectedRoles?: unknown; task?: unknown; permission?: unknown };
    if (typeof body.permission === "string" && body.permission) permission = body.permission;
    if (body && typeof body === "object") parsed = body as Record<string, unknown>;
    if (typeof body.code === "string") code = body.code;
    if (typeof body.message === "string") message = body.message;
    if (Array.isArray(body.conflicts)) conflicts = body.conflicts.flatMap(parseConflict);
    if (Array.isArray(body.affectedRoles)) affectedRoles = body.affectedRoles.filter((r): r is string => typeof r === "string");
    if (body.task && typeof body.task === "object") task = body.task;
  } catch {
    /* не JSON */
  }
  const retry = Number(res.headers.get("Retry-After"));
  return new BeautyApiError(res.status, code, message, Number.isFinite(retry) && retry > 0 ? retry : undefined, conflicts, affectedRoles, task, permission, parsed);
}
