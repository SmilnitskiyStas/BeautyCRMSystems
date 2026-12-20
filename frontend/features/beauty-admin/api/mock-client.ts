import { CURRENCIES } from "@/lib/i18n/config";
import { mockAccessCatalog } from "@/features/beauty-auth/access";
import { canSeeFinance } from "@/features/beauty-auth/permissions";
import type { Role } from "@/features/beauty-auth/types";
import { BeautyApiError } from "@/features/beauty-auth/errors";
import { CLIENT_TG_REASON } from "../cancellation";
import { dayIndex } from "../format";
import { mastersForCalendar } from "../calendar-masters";
import { closedDayInfo, localDateIn, validateClosure, weekdayOf } from "../closed-days";
import { pageUrlFrom, validateFeedbackMessage } from "../feedback";
import { isValidTimeZone } from "../locations-logic";
import { outsideHours } from "../location-hours";
import { activeLinks } from "../staff-links";
import { normalizeHours, validateHours } from "../working-hours";
import { DEMO_TZ, blocksOn, costSnapshotFor, demoToday, historySeed } from "../../beauty-shared/demo-seed";
import { buildWeekAvailability, countFreeSlots, dayAvailability, slotStarts, toMinutes, type PlaceRules } from "../../beauty-shared/availability";
import { addDaysYmd, instantToLocal, mondayOfYmd } from "../../beauty-shared/zone-time";
import type { BeautyAdminApi } from "./client";
import { createMockAi } from "./mock-ai";
import { createMockAnalytics } from "./mock-analytics";
import { createMockCosts } from "./mock-costs";
import { createMockInbox } from "./mock-inbox";
import { createMockInventory } from "./mock-inventory";
import { createMockInventoryV2 } from "./mock-inventory-v2";
import { createMockInventoryV3 } from "./mock-inventory-v3";
import { createMockProductOrders } from "./mock-product-orders";
import { createMockMarketing } from "./mock-marketing";
import { createMockTeam } from "./mock-team";
import { createMockPhones } from "./mock-phone";
import {
  AI_GOALS,
  AI_REQUESTS,
  AI_SEGMENTS,
  CLOSURES_SEED,
  DEFAULT_GREETING,
  INITIAL_CHANNELS,
  MOCK_CAPABILITIES,
  LOCATIONS,
  PRICE_LIST,
  ABSENCES_SEED,
  SERVICES,
  STAFF_SEED,
  clientProfileFor,
  clientSummaries,
  demoAppointments,
  type MockAbsence,
} from "./mock-data";
import type {
  Absence,
  AiChat,
  AiChatMessage,
  AbsenceConflict,
  AbsenceResult,
  AiPromoPlan,
  Appointment,
  BeautyLocation,
  CancelledBy,
  CancellationSettings,
  ChannelConfig,
  ClientNote,
  ClosedDayConflict,
  LocationClosure,
  LocationId,
  Overview,
  PromoDraft,
  PromoGoalId,
  ServiceCategoryStyle,
  StaffMember,
} from "../types";

/** Збережені кольори категорій (ключ - назва в нижньому регістрі). */
const CATEGORY_COLORS = new Map<string, ServiceCategoryStyle>();

/** Мітки часу заявок у mock: ліміт 5 на годину (§27.9). */
let feedbackLog: number[] = [];
/** Лише для тестів: скидає лічильник ліміту заявок. */
export const resetMockFeedback = () => {
  feedbackLog = [];
};

const LATENCY_MS = 150;
const wait = <T>(value: T): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), LATENCY_MS));

/** Історія записів для аналітики (§19): будується один раз на «сьогодні». */
let history: { today: string; list: Appointment[] } | null = null;
function analytics() {
  const today = demoToday();
  if (!history || history.today !== today) history = { today, list: historySeed(today) };
  return createMockAnalytics({
    appointments: [...history.list, ...allMockAppointments()],
    locations,
    staff,
    absences,
    closures,
    today,
    snapshotOf: (a) => costSnapshotFor(a, today),
  });
}

/** Ліміт `Analytics:DetailsPerUserPerMinute` (§24.2): у mock - стандартні 60 запитів на хвилину. */
const DETAILS_PER_MINUTE = 60;
const detailsCalls: number[] = [];

/** Змінний стан «сервера» в межах сесії браузера. */
const channels: ChannelConfig[] = INITIAL_CHANNELS.map((c) => ({ ...c, greeting: DEFAULT_GREETING, capabilities: MOCK_CAPABILITIES[c.id] }));
const requests = AI_REQUESTS.map((r) => ({ ...r }));
const chatMessages: AiChatMessage[] = [
  { from: "client", text: "Привіт! Нагадайте, о котрій мій запис?" },
  { from: "staff", text: "Добрий день, Олено! Ваш запис найближчим часом у Марини." },
  { from: "client", text: "Чудово, дякую! А чи буде знижка на педикюр?" },
];
/** Скасовані записи: хто, коли й чому (§16) - дані не видаляються. */
const cancelled = new Map<string, { at: string; by: CancelledBy; reason?: string }>();
const moved = new Map<string, string>();
/** Статуси, виставлені персоналом (PATCH status): id запису -> статус (§9, §24.4). */
const statusOverride = new Map<string, "confirmed" | "completed" | "no_show">();
/** Візити, підтверджені клієнтом кнопкою в чаті (§23.10): id запису -> UTC-момент. */
const clientConfirmed = new Map<string, string>();
const locations: BeautyLocation[] = structuredClone(LOCATIONS);
/** Закриття закладів на дати (§17). */
const closures: LocationClosure[] = structuredClone(CLOSURES_SEED());

/** Локальний «зараз» закладу `YYYY-MM-DDTHH:mm`. */
const nowLocal = () => instantToLocal(new Date().toISOString(), DEMO_TZ);

/** Роль демо-користувача збігається з `auth-provider` (NEXT_PUBLIC_MOCK_ROLE, за замовчуванням owner). */
const mockRole = () => process.env.NEXT_PUBLIC_MOCK_ROLE ?? "owner";
const isManager = () => mockRole() !== "specialist";
const MOCK_SPECIALIST_ID = "m";

/** Запис із урахуванням перенесень і скасувань; `cancelReason` лише керівникам (§16). */
function viewOf(a: Appointment): Appointment {
  // §26: запис за купоном - позначка й знижка (ціна до/після); повного коду немає, `codeHint` лише керівникам.
  const cp = mockMarketing.couponFor(a);
  const priced = cp
    ? (() => {
        const original = a.priceOriginal ?? PRICE_LIST.find((s) => s.serviceId === a.serviceId)?.price ?? (a.priceFinal ?? 0);
        return { coupon: cp.coupon, priceOriginal: original, priceFinal: Math.round((original * (100 - cp.discountPercent)) / 100) };
      })()
    : {};
  const base = { ...a, ...priced, startsAt: moved.get(a.id) ?? a.startsAt, ...(statusOverride.has(a.id) ? { status: statusOverride.get(a.id)! } : {}) };
  const c = cancelled.get(a.id);
  if (c) return { ...base, status: "cancelled" as const, cancelledAt: c.at, cancelledBy: c.by, ...(c.reason && isManager() ? { cancelReason: c.reason } : {}) };
  // §22.6.1: нагадування запису (точки плану) - лише керівникам.
  const reminders = mockInbox.remindersFor(base);
  const confirmedAt = clientConfirmed.get(a.id);
  return { ...base, ...(reminders ? { reminders } : {}), ...(confirmedAt ? { clientConfirmedAt: confirmedAt } : {}) };
}
const allMockAppointments = (): Appointment[] => demoAppointments().map(viewOf);
/** Майбутні активні (pending/confirmed) записи: правила has_future_appointments / timezone_locked / конфлікти. */
const isUpcoming = (a: Appointment) =>
  !cancelled.has(a.id) && (a.status === "pending" || a.status === "confirmed") && a.startsAt > nowLocal();
const upcomingAt = (locationId: string) => allMockAppointments().filter((a) => a.locationId === locationId && isUpcoming(a));
const hasFutureAt = (locationId: string) => upcomingAt(locationId).length > 0;

function assertCurrency(v: string) {
  if (!(CURRENCIES as readonly string[]).includes(v)) throw new BeautyApiError(422, "invalid_currency", "invalid currency");
}
/** §37.4: одна валюта на tenant (активні й неактивні заклади). */
function assertNetworkCurrency(currency: string, exceptId?: string) {
  const other = locations.find((l) => l.id !== exceptId && l.currency !== currency);
  if (!other) return;
  throw new BeautyApiError(409, "currency_mismatch", "mismatch", undefined, undefined, undefined, undefined, undefined, { networkCurrency: other.currency });
}

const locationRules = (locationId: string) => ({
  closedWeekdays: locations.find((l) => l.id === locationId)?.closedWeekdays ?? [],
  closures: closures.filter((c) => c.locationId === locationId),
});

const staff: StaffMember[] = structuredClone(STAFF_SEED);
/** Перевизначення ціни послуги по закладу: `serviceId|locationId` -> ціна. */
const locationPrices = new Map<string, number>();
const absences: MockAbsence[] = ABSENCES_SEED();
const mockInvites: { staffId: string; id: string; email: string; expiresAt: string }[] = [];

/** Правила доступності майстра в закладі (графік ∩ години ∩ вихідні) за поточним станом mock. */
function placeOf(master: StaffMember | undefined, locationId: string): PlaceRules | null {
  const link = master?.locations.find((l) => l.locationId === locationId && l.isActive !== false);
  const loc = locations.find((l) => l.id === locationId);
  if (!link || !loc) return null;
  return { masterHours: link.workingHours, locationHours: loc.workingHours, ...locationRules(locationId) };
}

/**
 * Активні записи закладу, що потрапляють на НОВІ закриті дні (`isNewlyClosed`) - без клієнтських даних (§17).
 * Враховуються лише майбутні pending/confirmed записи (як у backend).
 */
function conflictsOnNewClosedDays(locationId: string, isNewlyClosed: (date: string) => boolean): ClosedDayConflict[] {
  const tz = locations.find((l) => l.id === locationId)?.timezone;
  return upcomingAt(locationId)
    .filter((a) => isNewlyClosed(localDateIn(a.startsAt, tz)))
    .map((a) => ({
      appointmentId: a.id,
      startsAt: a.startsAt,
      serviceName: a.serviceName,
      specialistName: staff.find((m) => m.id === a.specialistId)?.name ?? "",
    }));
}

const confirmNeeded = (conflicts: ClosedDayConflict[]) =>
  new BeautyApiError(409, "has_appointments_on_closed_days", "appointments on closed days", undefined, conflicts);

const nowLabel = () => new Date().toISOString();
let cancellationSettings: CancellationSettings = {
  windowHours: 12,
  refundPercentInWindow: 50,
  refundPercentOutside: 100,
  deductFee: false,
  feePercent: 0,
  showTermsToClient: true,
  customTermsText: null,
};
const addedNotes: Record<string, ClientNote[]> = {};

const forbid = () => new BeautyApiError(403, "forbidden_role", "forbidden");
const notFound = () => new BeautyApiError(404, "not_found", "not found");

/** §28.11 у моку: відсутні поля - без змін; пара null - очистити; пара чисел у межах - задати; інакше 422 invalid_coordinates. */
function mockCoordinates(
  input: { latitude?: number | null; longitude?: number | null },
  current: { latitude?: number | null; longitude?: number | null } | null,
): { latitude: number | null; longitude: number | null } {
  const keep = { latitude: current?.latitude ?? null, longitude: current?.longitude ?? null };
  const { latitude: lat, longitude: lon } = input;
  if (lat === undefined && lon === undefined) return keep;
  if (lat == null && lon == null) return { latitude: null, longitude: null };
  const bad =
    typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180;
  if (bad) throw new BeautyApiError(422, "invalid_coordinates", "invalid coordinates");
  return { latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lon * 1e6) / 1e6 };
}

/** Правило видимості §13: `note` лише керівнику й автору; інакше поля немає взагалі. */
function view(a: MockAbsence): Absence {
  const { by, note, ...rest } = a;
  return isManager() || by === "me" ? { ...rest, note } : rest;
}

function conflictsFor(a: MockAbsence): AbsenceConflict[] {
  if (!isManager()) return [];
  return allMockAppointments()
    .filter((x) => x.specialistId === a.specialistId && isUpcoming(x))
    .filter((x) => x.startsAt.slice(0, 10) >= a.dateFrom && x.startsAt.slice(0, 10) <= a.dateTo)
    .map((x) => ({ appointmentId: x.id, startsAt: x.startsAt, serviceName: x.serviceName }));
}

function findAbsence(id: string): MockAbsence {
  const a = absences.find((x) => x.id === id);
  if (!a) throw notFound();
  return a;
}

function staffView(m: StaffMember): StaffMember {
  return isManager() ? m : { ...m, phone: null };
}

function findChannel(id: string): ChannelConfig {
  const c = channels.find((x) => x.id === id);
  if (!c) throw new Error(`Канал не знайдено: ${id}`);
  return c;
}

function locationName(id: string): string {
  return locations.find((l) => l.id === id)?.name ?? id;
}

const activeLocations = () => locations.filter((l) => l.isActive !== false);

/** Закритий запис (completed/cancelled/no_show) не змінюється: 409 appointment_closed, як на backend. */
function assertOpen(a: Appointment): void {
  if (a.status === "completed" || a.status === "cancelled" || a.status === "no_show") {
    throw new BeautyApiError(409, "appointment_closed", "closed");
  }
}

/** Перевірки переносу в порядку backend (§17-§18): slot_in_past, location_closed, specialist_unavailable, outside_location_hours, outside_working_hours, slot_unavailable. */
function checkMove(a: Appointment, startsAt: string): void {
  if (startsAt <= nowLocal()) throw new BeautyApiError(409, "slot_in_past", "past");
  const date = startsAt.slice(0, 10);
  const place = placeOf(staff.find((m) => m.id === a.specialistId), a.locationId);
  if (!place) throw new BeautyApiError(422, "specialist_not_at_location", "not at location");
  const day = dayAvailability(date, place, blocksOn(absences, a.specialistId, date));
  if (day.state === "location_closed") throw new BeautyApiError(409, "location_closed", "closed");
  if (day.state === "absence") throw new BeautyApiError(409, "specialist_unavailable", "absent");
  const start = toMinutes(startsAt.slice(11, 16));
  const inside = (list: { from: number; to: number }[]) => list.some((i) => i.from <= start && start + a.durationMinutes <= i.to);
  if (day.location && !inside(day.location)) throw new BeautyApiError(409, "outside_location_hours", "outside location hours");
  if (!inside(day.master)) throw new BeautyApiError(422, "outside_working_hours", "outside working hours");
  const clash = allMockAppointments().some((x) => {
    if (x.id === a.id || x.specialistId !== a.specialistId || x.status === "cancelled" || x.startsAt.slice(0, 10) !== date) return false;
    const s = toMinutes(x.startsAt.slice(11, 16));
    return start < s + x.durationMinutes && start + a.durationMinutes > s;
  });
  if (clash) throw new BeautyApiError(409, "slot_unavailable", "busy");
}

/** Вільні слоти сьогодні (KPI огляду): за найкоротшою послугою майстра, з урахуванням годин, відсутностей і зайнятого. */
function freeSlotsToday(locationId: LocationId | null): number {
  const today = demoToday();
  const now = nowLocal();
  const minStart = toMinutes(now.slice(11, 16));
  const appts = allMockAppointments().filter((a) => a.startsAt.slice(0, 10) === today && a.status !== "cancelled");
  let total = 0;
  for (const m of staff.filter((x) => x.isActive)) {
    const shortest = Math.min(...m.services.map((s) => SERVICES.find((x) => x.id === s.id)?.durationMinutes ?? 60), 600);
    for (const link of activeLinks(m).filter((l) => !locationId || l.locationId === locationId)) {
      const place = placeOf(m, link.locationId);
      if (!place) continue;
      const day = dayAvailability(today, place, blocksOn(absences, m.id, today));
      const busy = appts
        .filter((a) => a.specialistId === m.id && a.locationId === link.locationId)
        .map((a) => ({ from: toMinutes(a.startsAt.slice(11, 16)), to: toMinutes(a.startsAt.slice(11, 16)) + a.durationMinutes }));
      total += countFreeSlots(slotStarts(day, shortest, { busy, minStart }), shortest);
    }
  }
  return total;
}

/** «Команда й доступи» (§30.9) у демо-режимі; роль актора - `NEXT_PUBLIC_MOCK_ROLE`. */
const mockTeam = createMockTeam({ role: () => mockRole(), wait, today: () => demoToday() });

/** §26: згода, розсилки, купони. Прапорці mock: `NEXT_PUBLIC_MOCK_MARKETING=off` (marketing_disabled), `NEXT_PUBLIC_MOCK_ADMIN_GRANT=0`. */
const mockMarketing = createMockMarketing({
  role: mockRole,
  services: () => SERVICES,
  locations: () => locations,
  appointments: () => demoAppointments(),
  priceOf: (id) => PRICE_LIST.find((s) => s.serviceId === id)?.price ?? 1000,
});

/** §32: склад. Права за роллю (пресети §32.2); майстер бачить лише заклади свого профілю (демо-майстер `m`). */
const mockInventory = createMockInventory({
  role: mockRole,
  locations: () => locations,
  specialistLocationIds: () => staff.find((m) => m.id === "m")?.locations.map((l) => l.locationId) ?? [],
});

/** §32.16, §32.19 (етап 2a): норми матеріалів і сповіщення складу. */
const mockInventoryV2 = createMockInventoryV2({
  role: mockRole,
  services: () => SERVICES,
  locations: () => locations,
  specialistLocationIds: () => staff.find((m) => m.id === "m")?.locations.map((l) => l.locationId) ?? [],
  inventory: mockInventory,
});

/**
 * §32.24 (етап 2b): Telegram-сповіщення власнику. Прапорці mock: `NEXT_PUBLIC_MOCK_TG_ALERTS=off` (feature вимкнено),
 * `NEXT_PUBLIC_MOCK_TG_BOTS=0|2` (немає бота / кілька ботів). У браузері стани рухаються самі (кожні 6 с).
 */
const mockInventoryV3 = createMockInventoryV3({
  role: mockRole,
  featureEnabled: () => process.env.NEXT_PUBLIC_MOCK_TG_ALERTS !== "off",
  channels: () => {
    const n = process.env.NEXT_PUBLIC_MOCK_TG_BOTS;
    if (n === "0") return [];
    if (n === "2") return [{ id: "mock-tg-1", name: "Telegram-бот салону" }, { id: "mock-tg-2", name: "Telegram-бот барбершопу" }];
    return [{ id: "mock-tg-1", name: "Telegram-бот салону" }];
  },
  autoAdvanceMs: typeof window !== "undefined" && process.env.NODE_ENV !== "test" ? 6_000 : 0,
});

/** ADR-026 / §33.13: замовлення товарів клієнтами (адмін-API CRM). */
const mockProductOrders = createMockProductOrders({
  role: mockRole,
  locations: () => locations,
  specialistLocationIds: () => staff.find((m) => m.id === "m")?.locations.map((l) => l.locationId) ?? [],
  wait: typeof window !== "undefined" && process.env.NODE_ENV !== "test",
});

// `hasOrdersAt` - внутрішнє правило mock, не метод API.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { hasOrdersAt: _hasOrdersAt, ...productOrdersApi } = mockProductOrders;

const mockAi = createMockAi({ role: mockRole });
/** §25: телефони клієнтів; один екземпляр для картки клієнта, «Дзвінків» і inbox. */
const mockPhones = createMockPhones({ role: mockRole });
/** §24: собівартість послуг (мережа + override закладів). */
const mockCosts = createMockCosts({ role: mockRole, services: () => SERVICES, locations: () => locations });
/** §22: inbox, задачі дзвінків, вподобання й налаштування нагадувань. Клієнт-симуляція відповідей лише в браузері (не в тестах). */
const mockInbox = createMockInbox({
  role: mockRole,
  locations: () => locations,
  appointments: allMockAppointments,
  channels: () => channels,
  staffName: (id) => staff.find((m) => m.id === id)?.name ?? "",
  simulateClient: typeof window !== "undefined" && process.env.NODE_ENV !== "test",
  phones: mockPhones,
});

/**
 * Демо §23 (узгоджено з розмовою cv6): Марія Пономаренко (mp) підтвердила найближчий візит кнопкою в Telegram
 * і скасувала наступний («Скасовано клієнтом у Telegram»). Записи беруться з поточного демо-набору.
 */
(function seedClientButtonActions() {
  const mine = allMockAppointments()
    .filter((a) => a.clientId === "mp" && isUpcoming(a))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (mine[0]) clientConfirmed.set(mine[0].id, new Date(Date.now() - 590 * 60_000).toISOString());
  if (mine[1]) cancelled.set(mine[1].id, { at: new Date(Date.now() - 185 * 60_000).toISOString(), by: { type: "client" }, reason: CLIENT_TG_REASON });
})();

export const mockBeautyApi: BeautyAdminApi = {
  getAiSettings: mockAi.getAiSettings,
  saveAiSettings: mockAi.saveAiSettings,
  setAiKeySource: mockAi.setAiKeySource,
  getAiModels: mockAi.getAiModels,
  saveAiKey: mockAi.saveAiKey,
  deleteAiKey: mockAi.deleteAiKey,
  testAiKey: mockAi.testAiKey,
  getAiUsage: mockAi.getAiUsage,

  ...mockInventory,
  ...mockInventoryV2,
  ...productOrdersApi,
  getTelegramLink: mockInventoryV3.getTelegramLink,
  createTelegramLink: mockInventoryV3.createTelegramLink,
  deleteTelegramLink: mockInventoryV3.deleteTelegramLink,
  getServiceCosts: mockCosts.getServiceCosts,
  getServiceCostDetail: mockCosts.getServiceCostDetail,
  setServiceCost: mockCosts.setServiceCost,
  deleteServiceCost: mockCosts.deleteServiceCost,
  resolvePhonePending: mockPhones.resolvePhonePending,

  getPromotions: mockMarketing.getPromotions,
  getCoupons: mockMarketing.getCoupons,
  createCoupon: mockMarketing.createCoupon,
  revokeCoupon: mockMarketing.revokeCoupon,
  getClientCoupons: mockMarketing.getClientCoupons,
  checkCoupon: mockMarketing.checkCoupon,
  previewAudience: mockMarketing.previewAudience,
  getCampaigns: mockMarketing.getCampaigns,
  getCampaign: mockMarketing.getCampaign,
  createCampaign: mockMarketing.createCampaign,
  updateCampaign: mockMarketing.updateCampaign,
  deleteCampaign: mockMarketing.deleteCampaign,
  getCampaignPreview: mockMarketing.getCampaignPreview,
  confirmCampaign: mockMarketing.confirmCampaign,
  cancelCampaign: mockMarketing.cancelCampaign,
  getCampaignStats: mockMarketing.getCampaignStats,
  getCampaignCouponSummary: mockMarketing.getCampaignCouponSummary,
  getMarketingConsent: mockMarketing.getMarketingConsent,
  setMarketingConsent: mockMarketing.setMarketingConsent,

  getContactPreferences: mockInbox.getContactPreferences,
  setContactPreferences: mockInbox.setContactPreferences,
  getCallTasks: mockInbox.getCallTasks,
  updateCallTask: mockInbox.updateCallTask,
  getReminderSettings: mockInbox.getReminderSettings,
  saveReminderSettings: mockInbox.saveReminderSettings,
  getConversations: mockInbox.getConversations,
  getConversation: mockInbox.getConversation,
  replyToConversation: mockInbox.replyToConversation,
  resumeConversationAi: mockInbox.resumeConversationAi,
  resolveConversation: mockInbox.resolveConversation,
  markConversationRead: mockInbox.markConversationRead,

  getLocations: () => wait(activeLocations()),

  getManagedLocations: async () => {
    if (!isManager()) throw forbid();
    return wait(locations);
  },

  createLocation: async (input) => {
    if (!isManager()) throw forbid();
    const name = input.name.trim();
    if (!isValidTimeZone(input.timezone)) throw new BeautyApiError(422, "invalid_timezone", "invalid timezone");
    const currency = input.currency ?? "UAH";
    assertCurrency(currency);
    if (locations.some((l) => l.name.toLowerCase() === name.toLowerCase())) throw new BeautyApiError(409, "location_name_taken", "name taken");
    assertNetworkCurrency(currency);
    const created: BeautyLocation = {
      id: `loc${Date.now()}`,
      name,
      address: input.address.trim() || null,
      phone: input.phone.trim() || null,
      timezone: input.timezone.trim(),
      currency,
      isActive: true,
      closedWeekdays: [],
      workingHours: null,
      isDiscoverable: input.isDiscoverable === true,
      ...mockCoordinates(input, null),
    };
    locations.push(created);
    return wait(created);
  },

  updateLocation: async (id, input) => {
    if (!isManager()) throw forbid();
    const loc = locations.find((l) => l.id === id);
    if (!loc) throw notFound();
    const name = input.name.trim();
    if (!isValidTimeZone(input.timezone)) throw new BeautyApiError(422, "invalid_timezone", "invalid timezone");
    const currency = input.currency ?? loc.currency;
    assertCurrency(currency);
    if (locations.some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) throw new BeautyApiError(409, "location_name_taken", "name taken");
    if (loc.isActive !== false && !input.isActive && hasFutureAt(id)) throw new BeautyApiError(409, "has_future_appointments", "future");
    if (input.timezone.trim() !== loc.timezone && hasFutureAt(id)) throw new BeautyApiError(409, "timezone_locked", "locked");
    if (currency !== loc.currency) {
      if (allMockAppointments().some((a) => a.locationId === id) || mockProductOrders.hasOrdersAt(id)) throw new BeautyApiError(409, "currency_locked", "locked");
      assertNetworkCurrency(currency, id);
    }
    const coords = mockCoordinates(input, loc);
    Object.assign(loc, { currency, name, address: input.address.trim() || null, phone: input.phone.trim() || null, timezone: input.timezone.trim(), isActive: input.isActive, isDiscoverable: input.isDiscoverable ?? loc.isDiscoverable ?? false, ...coords });
    return wait(loc);
  },

  uploadLocationLogo: async (id, file) => {
    if (!isManager()) throw forbid();
    const loc = locations.find((l) => l.id === id);
    if (!loc) throw notFound();
    if (file.size > 10 * 1024 * 1024) throw new BeautyApiError(413, "file_too_large", "too large");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new BeautyApiError(415, "unsupported_image_type", "type");
    loc.logoUrl = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    return wait(loc);
  },

  deleteLocationLogo: async (id) => {
    if (!isManager()) throw forbid();
    const loc = locations.find((l) => l.id === id);
    if (!loc) throw notFound();
    loc.logoUrl = null;
    return wait(loc);
  },

  setClosedWeekdays: async (id, weekdays, confirm) => {
    if (!isManager()) throw forbid();
    const loc = locations.find((l) => l.id === id);
    if (!loc) throw new BeautyApiError(404, "location_not_found", "not found");
    const next = [...new Set(weekdays)];
    const old = loc.closedWeekdays ?? [];
    const added = next.filter((d) => !old.includes(d));
    if (added.length > 0 && !confirm) {
      // Дні, що вже закриті закриттям за датою, не є «новими».
      const conflicts = conflictsOnNewClosedDays(id, (date) => added.includes(weekdayOf(date)) && !closedDayInfo(date, locationRules(id)));
      if (conflicts.length > 0) throw confirmNeeded(conflicts);
    }
    loc.closedWeekdays = next;
    return wait(next);
  },

  setLocationWorkingHours: async (id, workingHours, confirm) => {
    if (!isManager()) throw forbid();
    const loc = locations.find((l) => l.id === id);
    if (!loc) throw new BeautyApiError(404, "location_not_found", "not found");
    if (workingHours && Object.keys(validateHours(workingHours)).length > 0) {
      throw new BeautyApiError(422, "invalid_working_hours", "invalid");
    }
    const next = workingHours ? normalizeHours(workingHours) : null;
    if (next && !confirm) {
      const rows = upcomingAt(id).map((a) => ({ a, startsAt: a.startsAt }));
      const bad = new Set(outsideHours(rows, next, loc.timezone).map((r) => r.a.id));
      const conflicts = rows
        .filter((r) => bad.has(r.a.id))
        .map(({ a, startsAt }) => ({
          appointmentId: a.id,
          startsAt,
          serviceName: a.serviceName,
          specialistName: staff.find((m) => m.id === a.specialistId)?.name ?? "",
        }));
      if (conflicts.length > 0) {
        throw new BeautyApiError(409, "has_appointments_outside_hours", "appointments outside hours", undefined, conflicts);
      }
    }
    loc.workingHours = next;
    return wait(next);
  },

  getClosures: async (id, { from, to }) => {
    const list = closures.filter((c) => c.locationId === id && c.dateTo >= from && c.dateFrom <= to);
    // `reason` лише керівникам (§17).
    return wait(list.map((c) => (isManager() ? c : { id: c.id, locationId: c.locationId, dateFrom: c.dateFrom, dateTo: c.dateTo })));
  },

  addClosure: async (id, input) => {
    if (!isManager()) throw forbid();
    if (!locations.some((l) => l.id === id)) throw new BeautyApiError(404, "location_not_found", "not found");
    if (validateClosure(input)) {
      const tooLong = (input.reason ?? "").trim().length > 200;
      throw new BeautyApiError(422, tooLong ? "invalid_reason" : "invalid_dates", "invalid");
    }
    if (closures.some((c) => c.locationId === id && c.dateFrom <= input.dateTo && c.dateTo >= input.dateFrom)) {
      throw new BeautyApiError(409, "closure_overlap", "overlap");
    }
    if (!input.confirm) {
      const before = locationRules(id);
      const conflicts = conflictsOnNewClosedDays(
        id,
        (date) => date >= input.dateFrom && date <= input.dateTo && !closedDayInfo(date, before),
      );
      if (conflicts.length > 0) throw confirmNeeded(conflicts);
    }
    const reason = input.reason?.trim();
    const created: LocationClosure = {
      id: `cl${Date.now()}`,
      locationId: id,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      ...(reason ? { reason } : {}),
    };
    closures.push(created);
    return wait(created);
  },

  deleteClosure: async (id, closureId) => {
    if (!isManager()) throw forbid();
    const k = closures.findIndex((c) => c.id === closureId && c.locationId === id);
    if (k < 0) throw notFound();
    closures.splice(k, 1);
    await wait(null);
  },

  getAccessCatalog: () => wait(mockAccessCatalog()),
  ...mockTeam,

  getOverview: (locationId) => {
    const today = demoToday();
    const todays = allMockAppointments()
      .filter((a) => a.startsAt.slice(0, 10) === today && a.status !== "cancelled" && (!locationId || a.locationId === locationId))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const revenue = todays.filter((a) => a.status === "completed").reduce((sum, a) => sum + (a.priceFinal ?? 0), 0);
    const seesFinance = canSeeFinance((process.env.NEXT_PUBLIC_MOCK_ROLE as Role | undefined) ?? "owner");
    const overview: Overview = {
      date: today,
      kpis: [
        { id: "appointments", value: todays.length, completed: todays.filter((a) => a.status === "completed").length },
        // Як у реальному API (§30.5): без `revenue.view = all` плитки виручки немає (роль демо - `NEXT_PUBLIC_MOCK_ROLE`).
        ...(seesFinance
          ? [{ id: "revenue" as const, value: revenue }]
          : []),
        { id: "newClients", value: new Set(todays.filter((a) => a.kind === "new").map((a) => a.clientId)).size },
        { id: "freeSlots", value: freeSlotsToday(locationId) },
      ],
      rows: todays.map((a) => ({
        id: a.id,
        time: a.startsAt.slice(11, 16),
        clientId: a.clientId,
        clientName: a.clientName,
        serviceName: a.serviceName,
        serviceId: a.serviceId,
        ...(SERVICES.find((s) => s.id === a.serviceId)?.category ? { serviceCategory: SERVICES.find((s) => s.id === a.serviceId)!.category! } : {}),
        specialistId: a.specialistId,
        specialistName: staff.find((m) => m.id === a.specialistId)?.name ?? "",
        locationId: a.locationId,
        locationName: locationName(a.locationId),
        status: a.status,
        durationMinutes: a.durationMinutes,
        ...(seesFinance && typeof a.priceFinal === "number" ? { priceFinal: a.priceFinal } : {}),
      })),
      clients: clientSummaries(allMockAppointments()),
    };
    return wait(overview);
  },

  getCalendarWeek: (requestedId, includeCancelled = false, requestedLocationId, weekOffset = 0) => {
    const weekStart = addDaysYmd(mondayOfYmd(demoToday()), 7 * weekOffset);
    const inWeek = (a: Appointment) => {
      const d = dayIndex(a.startsAt, weekStart);
      return d >= 0 && d <= 6;
    };
    const weekAppts = allMockAppointments().filter(inWeek);
    const live = weekAppts.filter((a) => a.status !== "cancelled");
    const me = isManager() ? null : MOCK_SPECIALIST_ID;
    const masters = mastersForCalendar(
      staff.map((m) => ({ id: m.id, name: m.name, isActive: m.isActive, locationNames: activeLinks(m).map((l) => l.locationName) })),
      live,
      me,
    );
    const specialistId = masters.find((m) => m.id === requestedId)?.id ?? masters[0]?.id ?? requestedId;
    const master = staff.find((m) => m.id === specialistId);
    // Заклад, обраний у календарі: доступність і записи рахуються для нього (майстер може працювати в кількох закладах).
    const links = activeLinks(master ?? { locations: [] }).filter((l) => locations.some((x) => x.id === l.locationId && x.isActive !== false));
    const chosen = links.find((l) => l.locationId === requestedLocationId) ?? links[0];
    const place = chosen ? placeOf(master, chosen.locationId) : null;
    const wa = place ? buildWeekAvailability(weekStart, place) : null;
    const mine = weekAppts.filter((a) => a.specialistId === specialistId && (includeCancelled || a.status !== "cancelled"));
    const appointments = mine.filter((a) => !chosen || a.locationId === chosen.locationId);
    return wait({
      weekStart,
      // `reason` лише керівникам: specialist отримує закритий день без причини.
      closedDays: wa?.closedDays.map((info) => (info && !isManager() ? { date: info.date, source: info.source } : info)),
      masters,
      specialistId,
      appointments,
      locations: links.map((l) => ({ id: l.locationId, name: l.locationName })),
      ...(chosen ? { locationId: chosen.locationId } : {}),
      ...(wa ? { availability: wa.availability, gridStartHour: wa.gridStartHour, gridEndHour: wa.gridEndHour } : {}),
      otherLocationsCount: mine.length - appointments.length,
    });
  },

  getUpcomingAppointmentsCount: async (specialistId) =>
    wait(allMockAppointments().filter((a) => a.specialistId === specialistId && isUpcoming(a)).length),

  moveAppointment: async (id, startsAt) => {
    const appt = allMockAppointments().find((a) => a.id === id);
    if (!appt) throw notFound();
    assertOpen(appt);
    checkMove(appt, startsAt);
    moved.set(id, startsAt);
    await wait(null);
  },

  setAppointmentStatus: async (id, status) => {
    const appt = allMockAppointments().find((a) => a.id === id);
    if (!appt) throw notFound();
    // specialist бачить і змінює лише власні записи (чужий = 404, як на backend).
    if (!isManager() && appt.specialistId !== MOCK_SPECIALIST_ID) throw notFound();
    assertOpen(appt);
    // Знімок собівартості для `completed` у mock-аналітиці береться з статусу запису (`costSnapshotFor`), тож окремого сховища не треба.
    statusOverride.set(id, status);
    await wait(null);
  },

  getCancellationSettings: () => wait(cancellationSettings),

  updateCancellationSettings: async (next) => {
    const text = (next.customTermsText ?? "").trim();
    if (text.length > 500) throw new BeautyApiError(422, "invalid_terms_text", "invalid_terms_text");
    cancellationSettings = { ...next, showTermsToClient: next.showTermsToClient ?? true, customTermsText: text === "" ? null : text };
    return wait(cancellationSettings);
  },

  cancelAppointment: async (id, reason) => {
    if (cancelled.has(id)) throw new BeautyApiError(409, "already_cancelled", "already");
    const text = reason?.trim().slice(0, 300);
    cancelled.set(id, {
      at: nowLabel(),
      by: { type: "staff", ...(isManager() ? { name: "Світлана Коваленко" } : {}) },
      ...(text ? { reason: text } : {}),
    });
    // Mock: політика ≤12 год → 50% повернення (рахує backend).
    const price = allMockAppointments().find((a) => a.id === id)?.priceFinal ?? 0;
    return wait({ refundAmount: Math.round(price * 0.5) });
  },

  getClients: () => wait(clientSummaries(allMockAppointments())),

  getClient: (id) => {
    const profile = clientProfileFor(id, allMockAppointments());
    const seed = clientSummaries(allMockAppointments()).find((x) => x.id === id);
    if (!profile || !seed) return wait(null);
    return wait({
      id,
      name: seed.name,
      tag: seed.tag,
      ...profile,
      notes: [...(addedNotes[id] ?? []), ...profile.notes],
      // §25.7: повний номер у картці - лише керівникам (specialist до клієнтів доступу не має).
      ...(isManager() ? { phoneInfo: mockPhones.info(id) } : {}),
    });
  },

  addClientNote: async (id, text) => {
    addedNotes[id] = [{ id: `n${Date.now()}`, text }, ...(addedNotes[id] ?? [])];
    await wait(null);
  },

  getStaff: () => wait(staff.map(staffView)),
  getStaffProfile: (id) => {
    const m = staff.find((x) => x.id === id);
    return wait(m ? staffView(m) : null);
  },
  getServices: () => wait(SERVICES),

  getServiceCategories: () => wait([...CATEGORY_COLORS.values()].map((c) => ({ ...c }))),

  setServiceCategoryColor: async (name, color) => {
    if (!isManager()) throw forbid();
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 100) throw new BeautyApiError(422, "invalid_name", "invalid name");
    const key = trimmed.toLowerCase();
    if (color === null) CATEGORY_COLORS.delete(key);
    else CATEGORY_COLORS.set(key, { name: trimmed, color });
    return wait({ name: trimmed, color });
  },

  createService: async (input) => {
    if (!isManager()) throw forbid();
    const name = input.name.trim();
    if (name.length < 1 || name.length > 200) throw new BeautyApiError(422, "invalid_name", "invalid name");
    if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 5 || input.durationMinutes > 720) throw new BeautyApiError(422, "invalid_duration", "invalid duration");
    const created = { id: `svc${Date.now()}${SERVICES.length}`, name, category: input.category.trim() || null, durationMinutes: input.durationMinutes };
    SERVICES.push(created);
    PRICE_LIST.push({ serviceId: created.id, name, durationMinutes: created.durationMinutes, price: 0 });
    return wait(created);
  },

  sendFeedback: async (input) => {
    // Дзеркало §27.9: порядок перевірок 422 -> 429; невалідні запити ліміт не витрачають.
    if (!["cooperation", "improvement", "bug"].includes(input.type)) throw new BeautyApiError(422, "invalid_type", "invalid type");
    if (!["low", "normal", "high", "critical"].includes(input.severity)) throw new BeautyApiError(422, "invalid_severity", "invalid severity");
    const text = input.message.trim();
    if (validateFeedbackMessage(text)) throw new BeautyApiError(422, "invalid_message", "invalid message");
    if (input.pageUrl !== undefined && pageUrlFrom(input.pageUrl) !== input.pageUrl) throw new BeautyApiError(422, "invalid_page_url", "invalid page url");
    const now = Date.now();
    feedbackLog = feedbackLog.filter((t) => now - t < 3_600_000);
    if (feedbackLog.length >= 5) throw new BeautyApiError(429, "rate_limited", "rate limited", Math.ceil((feedbackLog[0] + 3_600_000 - now) / 1000));
    feedbackLog.push(now);
    return wait({ id: `fb${now}${feedbackLog.length}` });
  },

  setServicePrice: async (serviceId, price, locationId) => {
    if (!isManager()) throw forbid();
    if (!SERVICES.some((s) => s.id === serviceId)) throw new BeautyApiError(404, "service_not_found", "not found");
    if (!Number.isFinite(price) || price < 0 || price > 1_000_000) throw new BeautyApiError(422, "validation_failed", "invalid price");
    if (locationId) {
      if (!locations.some((l) => l.id === locationId)) throw new BeautyApiError(404, "location_not_found", "not found");
      locationPrices.set(`${serviceId}|${locationId}`, price);
    } else {
      const row = PRICE_LIST.find((p) => p.serviceId === serviceId);
      if (row) row.price = price;
    }
    await wait(null);
  },

  createStaff: async (input) => {
    if (!isManager()) throw forbid();
    const member: StaffMember = {
      id: `st${Date.now()}`,
      name: input.name.trim(),
      phone: input.phone.trim() || null,
      position: input.position.trim() || null,
      isActive: true,
      services: SERVICES.filter((x) => input.serviceIds.includes(x.id)).map(({ id, name }) => ({ id, name })),
      locations: input.locationIds.map((id) => ({
        locationId: id,
        locationName: locationName(id),
        isActive: true,
        workingHours: normalizeHours(input.workingHours),
      })),
    };
    if (Object.keys(validateHours(input.workingHours)).length > 0) throw new BeautyApiError(422, "invalid_working_hours", "invalid");
    staff.push(member);
    return wait(member);
  },

  updateStaff: async (id, input) => {
    if (!isManager()) throw forbid();
    const m = staff.find((x) => x.id === id);
    if (!m) throw notFound();
    Object.assign(m, { name: input.name.trim(), phone: input.phone.trim() || null, position: input.position.trim() || null, isActive: input.isActive });
    await wait(null);
  },

  setStaffServices: async (id, serviceIds) => {
    if (!isManager()) throw forbid();
    const m = staff.find((x) => x.id === id);
    if (!m) throw notFound();
    m.services = SERVICES.filter((x) => serviceIds.includes(x.id)).map(({ id: sid, name }) => ({ id: sid, name }));
    await wait(null);
  },

  setStaffSchedule: async (id, locationId, workingHours) => {
    if (!isManager()) throw forbid();
    const m = staff.find((x) => x.id === id);
    if (!m) throw notFound();
    if (Object.keys(validateHours(workingHours)).length > 0) throw new BeautyApiError(422, "invalid_working_hours", "invalid");
    const loc = m.locations.find((l) => l.locationId === locationId);
    if (!loc) throw notFound();
    loc.workingHours = normalizeHours(workingHours);
    await wait(null);
  },

  inviteStaff: async (id, email) => {
    if (!isManager()) throw forbid();
    if (!staff.some((x) => x.id === id)) throw notFound();
    mockInvites.push({ staffId: id, id: crypto.randomUUID(), email, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() });
    return wait({ token: `mock-${crypto.randomUUID()}` });
  },

  getStaffInvites: async (staffId) => {
    if (!isManager()) throw forbid();
    return wait(mockInvites.filter((i) => i.staffId === staffId).map(({ id, email, expiresAt }) => ({ id, email, expiresAt })));
  },

  revokeInvite: async (inviteId) => {
    if (!isManager()) throw forbid();
    const k = mockInvites.findIndex((i) => i.id === inviteId);
    if (k >= 0) mockInvites.splice(k, 1);
    await wait(null);
  },

  getAbsences: ({ from, to, specialistId }) => {
    const list = absences.filter(
      (a) => a.dateTo >= from && a.dateFrom <= to && (!specialistId || a.specialistId === specialistId),
    );
    return wait(list.map(view));
  },

  createAbsence: async (specialistId, input): Promise<AbsenceResult> => {
    const manager = isManager();
    if (!manager && specialistId !== MOCK_SPECIALIST_ID) throw forbid();
    if (!staff.some((x) => x.id === specialistId)) throw notFound();
    if (input.dateTo < input.dateFrom) throw new BeautyApiError(422, "invalid_request", "invalid dates");
    const overlap = absences.some(
      (a) =>
        a.specialistId === specialistId &&
        (a.status === "requested" || a.status === "approved") &&
        a.dateFrom <= input.dateTo &&
        a.dateTo >= input.dateFrom,
    );
    if (overlap) throw new BeautyApiError(409, "absence_overlap", "overlap");
    const created: MockAbsence = {
      id: `ab${Date.now()}`,
      specialistId,
      type: input.type,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      status: manager ? "approved" : "requested",
      note: input.note ?? "",
      by: "me",
    };
    absences.push(created);
    return wait({ absence: view(created), conflicts: conflictsFor(created) });
  },

  approveAbsence: async (id): Promise<AbsenceResult> => {
    if (!isManager()) throw forbid();
    const a = findAbsence(id);
    a.status = "approved";
    return wait({ absence: view(a), conflicts: conflictsFor(a) });
  },

  rejectAbsence: async (id) => {
    if (!isManager()) throw forbid();
    findAbsence(id).status = "rejected";
    await wait(null);
  },

  cancelAbsence: async (id) => {
    const a = findAbsence(id);
    if (!isManager() && a.by !== "me") throw forbid();
    a.status = "cancelled";
    await wait(null);
  },
  getPriceList: () => wait(PRICE_LIST),

  previewPromotion: (draft: PromoDraft) => {
    const factor = (100 - draft.percent) / 100;
    const active = draft.locationIds.length > 0;
    const where = draft.locationIds.length === activeLocations().length ? null : draft.locationIds.map(locationName);
    const base = PRICE_LIST[0].price;
    return wait({
      rows: PRICE_LIST.map((s) => {
        const on = active && draft.serviceIds.includes(s.serviceId);
        return {
          ...s,
          promoPrice: on ? Math.round(s.price * factor) : null,
          where: on ? where : null,
        };
      }),
      locationNames: where,
      samplePrice: Math.round(base * factor),
      sampleOriginal: base,
    });
  },

  createPromotion: async (draft) => wait(mockMarketing.registerPromotion(draft)),

  getNetworkAnalytics: async (q) => wait(analytics().network(q)),
  getNetworkSeries: async (q) => wait(analytics().series(q)),
  getNetworkBreakdown: async (q) => wait(analytics().networkBreakdown(q)),
  getNetworkDetails: async (q) => {
    if (!isManager()) throw forbid();
    const t = Date.now();
    while (detailsCalls.length > 0 && t - detailsCalls[0] >= 60_000) detailsCalls.shift();
    if (detailsCalls.length >= DETAILS_PER_MINUTE) throw new BeautyApiError(429, "rate_limited", "rate_limited", 30);
    detailsCalls.push(t);
    return wait(analytics().details(q));
  },
  getLocationsAnalytics: async (q) => wait(analytics().locations(q)),
  getLocationBreakdown: async (locationId, q) => wait(analytics().breakdown(locationId, q)),
  getPromotionAnalytics: async (q) => wait({ rows: analytics().promotions(q) }),

  getChannels: () => wait(channels),

  updateChannel: async (id, patch) => {
    const c = findChannel(id);
    const { handoff, ...rest } = patch;
    Object.assign(c, rest);    if (handoff) c.handoff = { ...c.handoff, ...handoff };
    return wait(c);
  },

  connectChannel: async ({ id, secret }) => {
    const c = findChannel(id);
    if (!c.capabilities?.connectable) throw new BeautyApiError(409, "channel_unsupported", "unsupported");
    if (!secret.trim()) throw new BeautyApiError(422, "token_invalid", "token_invalid");
    c.connected = true;
    c.maskedSecret = "••••••••••••";
    c.externalAccountId = `demo-${c.id}`;
    c.externalAccountLabel = c.id === "tg" ? "@beauty_lab_demo_bot" : "@beauty.lab.demo";
    c.externalAccountVerifiedAt = new Date().toISOString();
    c.lastError = undefined;
    c.lastErrorAt = undefined;
    return wait(c);
  },

  disconnectChannel: async (id) => {
    const c = findChannel(id);
    c.connected = false;
    c.maskedSecret = null;
    c.externalAccountId = undefined;
    c.externalAccountLabel = undefined;
    c.externalAccountVerifiedAt = undefined;
    return wait(c);
  },

  /** §23.4: оновлення меню команд бота (лише Telegram; owner/admin). Токена в UI й у відповіді немає. */
  syncTelegramCommands: async (id) => {
    if (!isManager()) throw forbid();
    const c = findChannel(id);
    if (c.id !== "tg") throw new BeautyApiError(409, "channel_unsupported", "unsupported");
    if (!c.connected) throw new BeautyApiError(409, "channel_inactive", "inactive");
    await wait(null);
  },

  getAiRequests: () => wait(requests),

  approveAiRequest: async (id) => {
    const r = requests.find((x) => x.id === id);
    if (r) r.replied = true;
    await wait(null);
  },

  getAiChat: () => {
    const chat: AiChat = {
      clientName: "Олена Кравченко",
      channel: "Telegram",
      messages: chatMessages,
      suggestions: [
        "Так, на педикюр діє −15% до 14 жовтня. Додати його до вашого візиту?",
        "Можу записати вас на педикюр одразу після манікюру, щоб не приходити двічі.",
        "Нагадаю про акції ближче до візиту.",
      ],
      context: [
        { label: "Статус", value: "VIP, 24 візити" },
        { label: "Майстер", value: "Марина Бойко" },
        { label: "Наступний запис", value: "19 жовт., 15:00" },
      ],
      warning: "Алергія на латекс. AI враховує це в пропозиціях.",
    };
    return wait(chat);
  },

  sendAiChatMessage: async (text) => {
    chatMessages.push({ from: "staff", text });
    await wait(null);
  },

  getAiPromoPlan: (goalId: PromoGoalId) => {
    const g = AI_GOALS[goalId];
    const plan: AiPromoPlan = {
      goalId,
      goals: (Object.keys(AI_GOALS) as PromoGoalId[]).map((id) => ({ id, label: AI_GOALS[id].label })),
      reason: g.reason,
      when: g.when,
      percent: g.percent,
      rows: g.rows.map(([name, old]) => ({ name, old, price: Math.round((old * (100 - g.percent)) / 100) })),
      text: g.text(g.percent),
      segments: AI_SEGMENTS,
      recommendedSegmentIds: g.rec,
    };
    return wait(plan);
  },

  launchAiCampaign: ({ segmentIds }) =>
    wait({ reach: AI_SEGMENTS.filter((s) => segmentIds.includes(s.id)).reduce((a, s) => a + s.count, 0) }),
};
