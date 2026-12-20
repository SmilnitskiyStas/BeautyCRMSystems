import type { Translator } from "@/lib/i18n";
import { ukT } from "@/lib/i18n/uk";
import { PERMISSION_LEVELS, levelIndex, type AccessCatalog, type AccessCatalogConstraint, type AccessCatalogPermission } from "@/features/beauty-auth/access";
import { BeautyApiError, humanizeError } from "@/features/beauty-auth/errors";
import type { Role } from "@/features/beauty-auth/types";
import type { AccessChange, NotEditableReason, PermissionValues, UserAccess } from "./types";

/** Підписи каталогу (блоки, права, рівні) - у словнику `team`; каталог з API їх не містить (§30.2). Крапка в ключі права -> `_`. */
const LEVEL_KEY: Record<string, Record<string, string>> = {
  "calendar.view": { none: "noAccess", own: "ownVisits", all: "allVisits" },
  "calendar.manage": { none: "noEdit", own: "ownVisits", all: "allVisits" },
  "clients.view": { none: "noAccess", own: "ownClients", all: "allClients" },
  "clients.edit": { none: "noEdit", own: "ownClients", all: "allClients" },
  "clients.contacts": { masked: "masked", full: "fullContacts" },
  "clients.calls": { none: "noAccess", all: "allTasks" },
  "revenue.view": { none: "noAccess", own: "ownRevenue", all: "allAnalytics" },
  "revenue.costs": { none: "noAccess", view: "view", edit: "viewEdit" },
  "channels.inbox": { none: "noAccess", view: "viewOnly", reply: "viewReply" },
  "channels.settings": { none: "noAccess", edit: "editSettings" },
  "ai.use": { none: "noAccess", use: "allowed" },
  "ai.settings": { none: "noAccess", edit: "editSettings" },
  "services.catalog": { view: "viewOnly", edit: "viewEdit" },
  "marketing.campaigns": { none: "noAccess", edit: "createRun" },
  "staff.access": { own: "myProfile", all: "staffList", edit: "staffManage" },
  "locations.access": { own: "myLocations", all: "allLocations", edit: "locationsManage" },
  "settings.general": { none: "noAccess", view: "viewOnly", edit: "viewEdit" },
  "team.manage": { none: "noAccess", manage: "manage" },
  "inventory.view": { none: "noAccess", own: "specialistLocations", all: "allLocations" },
  "inventory.manage": { none: "noEdit", own: "specialistLocations", all: "allLocationsCatalog" },
  "inventory.costs": { none: "noAccess", view: "view", edit: "viewEdit" },
};

type TeamKey = Parameters<Translator<"team">>[0];
const label = (t: Translator<"team">, key: string, fallback: string) => (t.has(key) ? t(key as TeamKey) : fallback);

export const permTitle = (key: string, t: Translator<"team"> = ukT("team")) => label(t, `permission.${key.replace(".", "_")}`, key);
export const levelLabel = (key: string, level: string, t: Translator<"team"> = ukT("team")) => label(t, `level.${LEVEL_KEY[key]?.[level]}`, level);
export const roleTitle = (r: string, t: Translator<"team"> = ukT("team")) => label(t, `role.${r}`, r);
export const auditLabel = (action: string, t: Translator<"team"> = ukT("team")) => label(t, `audit.${action}`, action);

const levelsOf = (key: string): readonly string[] => (PERMISSION_LEVELS as Record<string, readonly string[]>)[key] ?? [];
const lowest = (key: string) => levelsOf(key)[0] ?? "none";

/** Збережене значення (для директора granted порожній, тому беремо ефективне). */
const baseOf = (a: UserAccess) => (a.notEditableReason === "owner" ? a.effective : a.granted);

/** Поточне значення ключа в редакторі: чернетка, інакше збережене. */
export function currentValue(a: UserAccess, key: string, draft: PermissionValues): string {
  return draft[key] ?? baseOf(a)[key] ?? lowest(key);
}

const NOT_EDITABLE_KEY = { owner: "reason.notEditableOwner", self: "reason.notEditableSelf", rank: "reason.notEditableRank" } as const satisfies Record<NotEditableReason, string>;

export interface OptionState {
  disabled: boolean;
  /** Чому недоступно; показується текстом біля варіанта (не лише кольором). */
  reason?: string;
}

/** Чи можна вибрати рівень і чому ні. Порядок причин за §30.9.3: «видано директором» раніше за «модуль вимкнено». */
export function optionState(a: UserAccess, key: string, level: string, draft: PermissionValues, t: Translator<"team"> = ukT("team")): OptionState {
  const selected = currentValue(a, key, draft) === level;
  if (!a.editable) {
    return { disabled: true, ...(selected ? {} : { reason: a.notEditableReason ? t(NOT_EDITABLE_KEY[a.notEditableReason]) : t("reason.unavailable") }) };
  }
  if (selected) return { disabled: false };
  if (a.locked.includes(key)) return { disabled: true, reason: t("reason.locked") };
  const levels = levelsOf(key);
  const raising = levels.indexOf(level) > levels.indexOf(a.granted[key] ?? lowest(key));
  if (a.moduleDisabled.includes(key) && raising) return { disabled: true, reason: t("reason.module") };
  if (!(a.assignable[key] ?? []).includes(level)) {
    return { disabled: true, reason: t(key === "team.manage" ? "reason.adminOnly" : "reason.ceiling") };
  }
  return { disabled: false };
}

/** Відмінності чернетки від збереженого (лише справжні зміни). */
export function draftChanges(a: UserAccess, draft: PermissionValues): AccessChange[] {
  const base = baseOf(a);
  return Object.entries(draft)
    .filter(([k, v]) => v !== (base[k] ?? lowest(k)))
    .map(([k, v]) => ({ permission: k, from: base[k] ?? lowest(k), to: v }));
}

/** Підпис для рівня з `scope: "menu"` (Q-C3): рівень змінює лише меню, довідник видно в обох. */
export function menuScopeNote(p: AccessCatalogPermission | undefined, level: string, t: Translator<"team"> = ukT("team")): string | null {
  return p?.scope === "menu" && p.menuLevels?.includes(level) ? t("reason.menuOnly") : null;
}

export interface Violation {
  permission: string;
  text: string;
}

/** Локальна перевірка обмежень каталогу (§30.2) на повному наборі; backend перевіряє повторно (422 `permission_inconsistent`). */
export function findViolations(constraints: AccessCatalogConstraint[], values: PermissionValues, role: Role, t: Translator<"team"> = ukT("team")): Violation[] {
  const get = (k: string) => values[k] ?? lowest(k);
  const out: Violation[] = [];
  for (const c of constraints) {
    const v = get(c.key);
    if (c.type === "lte" && c.other && levelIndex(c.key, v) > levelIndex(c.key, get(c.other))) {
      out.push({ permission: c.key, text: t("violation.lte", { name: permTitle(c.key, t), other: permTitle(c.other, t), level: levelLabel(c.other, get(c.other), t) }) });
    } else if (c.type === "requires" && c.other && c.level && levelIndex(c.key, v) > 0 && levelIndex(c.other, get(c.other)) < levelIndex(c.other, c.level)) {
      out.push({ permission: c.key, text: t("violation.requires", { name: permTitle(c.key, t), other: permTitle(c.other, t), level: levelLabel(c.other, c.level, t) }) });
    } else if (c.type === "roleCeiling" && c.roles && levelIndex(c.key, v) > 0 && !c.roles.includes(role)) {
      out.push({ permission: c.key, text: t("violation.roleCeiling", { name: permTitle(c.key, t), roles: c.roles.map((r) => roleTitle(r, t)).join(", ") }) });
    }
  }
  return out;
}

/** Текст для `422 permission_inconsistent {violations}` з backend. */
export function violationText(v: { permission?: unknown; rule?: unknown; other?: unknown; level?: unknown }, t: Translator<"team"> = ukT("team")): string {
  const key = String(v.permission ?? "");
  const other = typeof v.other === "string" ? v.other : "";
  if (v.rule === "requires" && other) return t("violation.requires", { name: permTitle(key, t), other: permTitle(other, t), level: levelLabel(other, String(v.level ?? ""), t) });
  if (v.rule === "lte" && other) return t("violation.lteShort", { name: permTitle(key, t), other: permTitle(other, t) });
  return t("violation.generic", { name: permTitle(key, t) });
}

/** Блоки каталогу як «основне право + підпункти»: перший ключ блоку - основний. */
export function blockEntries(catalog: AccessCatalog, t: Translator<"team"> = ukT("team")) {
  return catalog.blocks
    .filter((b) => b.permissions.length > 0)
    .map((b) => ({ block: b.block, title: label(t, `block.${b.block}`, b.block), main: b.permissions[0]!, subs: b.permissions.slice(1) }));
}

/** Рівні, доступні запрошувачу в діалозі: до його власного ефективного рівня (сервер обріже ще й за стелею, `clamped`). */
export function inviteAssignable(actorLevel: (key: string) => string, role: Role): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [key, levels] of Object.entries(PERMISSION_LEVELS as Record<string, readonly string[]>)) {
    const max = levelIndex(key, actorLevel(key));
    out[key] = key === "team.manage" && role !== "admin" ? [] : levels.filter((_, i) => i <= max);
  }
  return out;
}

/** Людські повідомлення про помилку запису доступу (§30.11): перелік причин із тіла відповіді або загальний текст. */
export function accessErrorMessages(e: unknown, t: Translator<"team"> = ukT("team"), errorText: (e: unknown, fallback?: string) => string = humanizeError): string[] {
  if (e instanceof BeautyApiError) {
    const body = e.body ?? {};
    const keys = Array.isArray(body.permissions) ? body.permissions.filter((x): x is string => typeof x === "string") : [];
    if (e.code === "permission_inconsistent" && Array.isArray(body.violations) && body.violations.length > 0) {
      return body.violations.map((v) => violationText((v ?? {}) as Record<string, unknown>, t));
    }
    if (e.code === "permission_ceiling" && keys.length > 0) {
      return [t("error.ceiling", { names: keys.map((k) => permTitle(k, t)).join(", ") })];
    }
    if (e.code === "module_disabled" && e.status === 422 && keys.length > 0) {
      return [t("error.module", { names: keys.map((k) => permTitle(k, t)).join(", ") })];
    }
    if (e.code === "invalid_level" || e.code === "invalid_permission") {
      return [t("error.catalogChanged")];
    }
  }
  return [errorText(e, t("error.saveFailed"))];
}
