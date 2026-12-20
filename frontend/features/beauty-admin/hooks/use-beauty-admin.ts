"use client";

import { useCallback, useState } from "react";
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { beautyApi } from "../api";
import { runCreateService, type CreateProgress, type ServiceCreatePlan } from "../service-create";
import type {
  AiKeyDeleteInput,
  AiKeySaveInput,
  AiKeySource,
  AiSettingsInput,
  AnalyticsQuery,
  CancellationSettings,
  ChannelConfig,
  ChannelId,
  ChannelPatch,
  ClosureInput,
  PatchableStatus,
  LocationId,
  Weekday,
  LocationInput,
  PromoDraft,
  PromoGoalId,
  ServiceCategoryColor,
  AbsenceInput,
  StaffCreateInput,
  StaffUpdateInput,
  WorkingHours,
} from "../types";

export const beautyKeys = {
  locations: ["beauty", "locations"] as const,
  managedLocations: ["beauty", "locations", "manage"] as const,
  closures: (id: LocationId, from: string, to: string) => ["beauty", "closures", id, from, to] as const,
  overview: (loc: LocationId | null) => ["beauty", "overview", loc] as const,
  // weekOffset у ключі лише коли ≠0: поточний тиждень зберігає старий ключ (інвалідація за префіксом не змінюється).
  calendar: (id: string, includeCancelled = false, locationId = "", weekOffset = 0) =>
    (weekOffset ? ["beauty", "calendar", id, includeCancelled, locationId, weekOffset] : ["beauty", "calendar", id, includeCancelled, locationId]) as readonly unknown[],
  upcoming: (id: string) => ["beauty", "upcoming", id] as const,
  clients: ["beauty", "clients"] as const,
  client: (id: string) => ["beauty", "client", id] as const,
  staff: ["beauty", "staff"] as const,
  staffProfile: (id: string) => ["beauty", "staff", id] as const,
  services: ["beauty", "services"] as const,
  serviceCategories: ["beauty", "service-categories"] as const,
  staffInvites: (id: string) => ["beauty", "staff-invites", id] as const,
  absences: (from: string, to: string, specialistId?: string) => ["beauty", "absences", from, to, specialistId ?? null] as const,
  priceList: ["beauty", "price-list"] as const,
  promoPreview: (d: PromoDraft) => ["beauty", "promo-preview", d] as const,
  // §19: ключі містять from/to (і compare там, де він змінює відповідь).
  network: (q: AnalyticsQuery) => ["beauty", "analytics", "network", q.from, q.to, q.compare] as const,
  networkBreakdown: (q: AnalyticsQuery) => ["beauty", "analytics", "breakdown-network", q.from, q.to, q.compare] as const,
  networkSeries: (q: Pick<AnalyticsQuery, "from" | "to">) => ["beauty", "analytics", "series", q.from, q.to] as const,
  locationsAnalytics: (q: AnalyticsQuery) => ["beauty", "analytics", "locations", q.from, q.to, q.compare] as const,
  locationBreakdown: (id: LocationId, q: Pick<AnalyticsQuery, "from" | "to">) => ["beauty", "analytics", "breakdown", id, q.from, q.to] as const,
  promoAnalytics: (q: AnalyticsQuery) => ["beauty", "analytics", "promotions", q.from, q.to, q.compare] as const,
  channels: ["beauty", "channels"] as const,
  cancellation: ["beauty", "settings", "cancellation"] as const,
  aiSettings: ["beauty", "ai", "settings"] as const,
  aiModels: ["beauty", "ai", "models"] as const,
  aiUsage: (months: number) => ["beauty", "ai", "usage", months] as const,
  aiRequests: ["beauty", "ai", "requests"] as const,
  aiChat: ["beauty", "ai", "chat"] as const,
  aiPlan: (goal: PromoGoalId) => ["beauty", "ai", "plan", goal] as const,
  // §32: склад. Усі ключі під `["beauty","inventory"]`, тож мутація інвалідує групу одним викликом.
  inventory: {
    all: ["beauty", "inventory"] as const,
    scope: ["beauty", "inventory", "scope"] as const,
    telegramLink: ["beauty", "inventory", "telegram-link"] as const,
    products: (q: object) => ["beauty", "inventory", "products", q] as const,
    product: (id: string) => ["beauty", "inventory", "product", id] as const,
    categories: ["beauty", "inventory", "categories"] as const,
    suppliers: (q: object) => ["beauty", "inventory", "suppliers", q] as const,
    stock: (q: object) => ["beauty", "inventory", "stock", q] as const,
    summary: (q: object) => ["beauty", "inventory", "summary", q] as const,
    batches: (q: object) => ["beauty", "inventory", "batches", q] as const,
    movements: (q: object) => ["beauty", "inventory", "movements", q] as const,
    operations: (q: object) => ["beauty", "inventory", "operations", q] as const,
    stocktakes: (q: object) => ["beauty", "inventory", "stocktakes", q] as const,
    stocktake: (id: string) => ["beauty", "inventory", "stocktake", id] as const,
    // етап 2a: норми послуги - під префіксом складу; перелік норм і сповіщення - ПОЗА ним (операції складу
    // `await`-ять інвалідацію K.all, тож збій фонового запиту сповіщень/переліку не повинен затримувати мутацію).
    materials: (serviceId: string) => ["beauty", "inventory", "materials", serviceId] as const,
    materialsList: ["beauty", "inventory-materials", "list"] as const,
    alerts: (q: object) => ["beauty", "inventory-alerts", "list", q] as const,
    alertsUnread: ["beauty", "inventory-alerts", "unread"] as const,
    // ADR-026: замовлення товарів - теж поза префіксом складу (з тієї ж причини, що й сповіщення).
    ordersAll: ["beauty", "inventory-orders"] as const,
    orders: (q: object) => ["beauty", "inventory-orders", "list", q] as const,
    orderCounts: ["beauty", "inventory-orders", "counts"] as const,
    order: (id: string) => ["beauty", "inventory-orders", "order", id] as const,
  },
};

export const useLocations = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.locations, queryFn: () => beautyApi.getLocations(), enabled });

export const useManagedLocations = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.managedLocations, queryFn: () => beautyApi.getManagedLocations(), enabled });

function useInvalidateLocations() {
  const qc = useQueryClient();
  // Префікс ["beauty","locations"] охоплює і довідник, і список керування; календар і персонал показують назви закладів.
  return () => {
    void qc.invalidateQueries({ queryKey: beautyKeys.locations });
    void qc.invalidateQueries({ queryKey: beautyKeys.staff });
  };
}

export function useCreateLocation() {
  const invalidate = useInvalidateLocations();
  return useMutation({ mutationFn: (input: LocationInput) => beautyApi.createLocation(input), onSuccess: invalidate });
}

export function useUpdateLocation(id: string) {
  const invalidate = useInvalidateLocations();
  return useMutation({ mutationFn: (input: LocationInput) => beautyApi.updateLocation(id, input), onSuccess: invalidate });
}

export function useLocationLogoMutations(id: string) {
  const invalidate = useInvalidateLocations();
  return {
    upload: useMutation({ mutationFn: (file: File) => beautyApi.uploadLocationLogo(id, file), onSuccess: invalidate }),
    remove: useMutation({ mutationFn: () => beautyApi.deleteLocationLogo(id), onSuccess: invalidate }),
  };
}

/** Закриття закладу на дати (§17); `reason` у відповіді лише для керівників. */
export const useClosures = (locationId: LocationId, range: { from: string; to: string }, enabled = true) =>
  useQuery({
    queryKey: beautyKeys.closures(locationId, range.from, range.to),
    queryFn: () => beautyApi.getClosures(locationId, range),
    enabled,
  });

/** Вихідні/закриття змінюють календар (затінені дні), довідник закладів і слоти. */
function useInvalidateClosedDays() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["beauty", "closures"] });
    void qc.invalidateQueries({ queryKey: beautyKeys.locations });
    void qc.invalidateQueries({ queryKey: ["beauty", "calendar"] });
  };
}

export function useSetClosedWeekdays(locationId: LocationId) {
  const invalidate = useInvalidateClosedDays();
  return useMutation({
    mutationFn: ({ weekdays, confirm }: { weekdays: Weekday[]; confirm?: boolean }) =>
      beautyApi.setClosedWeekdays(locationId, weekdays, confirm),
    onSuccess: invalidate,
  });
}

/** Години роботи закладу (§18.1): впливають на слоти, календар і довідник закладів. */
export function useSetLocationWorkingHours(locationId: LocationId) {
  const invalidate = useInvalidateClosedDays();
  return useMutation({
    mutationFn: ({ workingHours, confirm }: { workingHours: WorkingHours | null; confirm?: boolean }) =>
      beautyApi.setLocationWorkingHours(locationId, workingHours, confirm),
    onSuccess: invalidate,
  });
}

export function useAddClosure(locationId: LocationId) {
  const invalidate = useInvalidateClosedDays();
  return useMutation({ mutationFn: (input: ClosureInput) => beautyApi.addClosure(locationId, input), onSuccess: invalidate });
}

export function useDeleteClosure(locationId: LocationId) {
  const invalidate = useInvalidateClosedDays();
  return useMutation({ mutationFn: (closureId: string) => beautyApi.deleteClosure(locationId, closureId), onSuccess: invalidate });
}

export const useOverview = (locationId: LocationId | null) =>
  useQuery({
    queryKey: beautyKeys.overview(locationId),
    queryFn: () => beautyApi.getOverview(locationId),
    placeholderData: keepPreviousData,
  });

export const useCalendarWeek = (specialistId: string, includeCancelled = false, locationId = "") =>
  useQuery({
    queryKey: beautyKeys.calendar(specialistId, includeCancelled, locationId),
    queryFn: () => beautyApi.getCalendarWeek(specialistId, includeCancelled, locationId || undefined),
    placeholderData: keepPreviousData,
  });

/** Тиждень (поточний + weekOffset) по кількох майстрах (для зведеного планера на «Огляді»). */
export const useWeekOverview = (specialistIds: string[], locationId: LocationId | null = null, weekOffset = 0) =>
  useQueries({
    queries: specialistIds.map((id) => ({
      queryKey: beautyKeys.calendar(id, false, locationId ?? "", weekOffset),
      queryFn: () => beautyApi.getCalendarWeek(id, false, locationId ?? undefined, weekOffset),
      placeholderData: keepPreviousData,
    })),
  });

/** Скільки майбутніх pending/confirmed записів у майстра (перед деактивацією). */
export const useUpcomingAppointmentsCount = (specialistId: string, enabled = true) =>
  useQuery({
    queryKey: beautyKeys.upcoming(specialistId),
    queryFn: () => beautyApi.getUpcomingAppointmentsCount(specialistId),
    enabled,
    staleTime: 0,
  });

/**
 * Префікс усіх запитів календаря. Ключ тижня містить id майстра, який у owner/admin за замовчуванням порожній («перший майстер»,
 * `chosenId = ""`), тож інвалідація за `["beauty","calendar", <id з відповіді>]` не збігалась із ключем і календар після
 * перенесення/скасування/зміни статусу НЕ перечитувався (TASK-775). Тому - лише спільний префікс.
 */
const CALENDAR_PREFIX = ["beauty", "calendar"] as const;

export function useCancelAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => beautyApi.cancelAppointment(id, reason),
    onSuccess: () => {
      // Префікс охоплює календар з/без скасованих; скасований запис потрапляє в історію клієнта.
      void qc.invalidateQueries({ queryKey: CALENDAR_PREFIX });
      void qc.invalidateQueries({ queryKey: ["beauty", "client"] });
      void qc.invalidateQueries({ queryKey: ["beauty", "upcoming"] });
    },
  });
}

export function useMoveAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, startsAt }: { id: string; startsAt: string }) => beautyApi.moveAppointment(id, startsAt),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CALENDAR_PREFIX });
      void qc.invalidateQueries({ queryKey: ["beauty", "upcoming"] });
      void qc.invalidateQueries({ queryKey: ["beauty", "overview"] });
    },
  });
}

/**
 * Зміна статусу запису (confirmed | completed | no_show). Статус впливає на календар, огляд (виручка/KPI), профіль і список клієнтів
 * (візити, витрати) та аналітику (виручка, собівартість, виплати) - тож інвалідуємо всі ці префікси, а при помилці
 * (напр. 409 appointment_closed після паралельної зміни) теж оновлюємо календар.
 */
export function useSetAppointmentStatus() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: CALENDAR_PREFIX });
    void qc.invalidateQueries({ queryKey: ["beauty", "overview"] });
    void qc.invalidateQueries({ queryKey: ["beauty", "client"] });
    void qc.invalidateQueries({ queryKey: ["beauty", "clients"] });
    void qc.invalidateQueries({ queryKey: ["beauty", "analytics"] });
    void qc.invalidateQueries({ queryKey: ["beauty", "upcoming"] });
  };
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: PatchableStatus }) => beautyApi.setAppointmentStatus(id, status),
    onSuccess: refresh,
    onError: refresh,
  });
}

export const useCancellationSettings = () =>
  useQuery({ queryKey: beautyKeys.cancellation, queryFn: () => beautyApi.getCancellationSettings() });

export function useUpdateCancellationSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: CancellationSettings) => beautyApi.updateCancellationSettings(s),
    onSuccess: (saved) => qc.setQueryData(beautyKeys.cancellation, saved),
  });
}

export const useClients =() =>
  useQuery({ queryKey: beautyKeys.clients, queryFn: () => beautyApi.getClients() });

export const useClient = (id: string) =>
  useQuery({ queryKey: beautyKeys.client(id), queryFn: () => beautyApi.getClient(id) });

export function useAddClientNote(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => beautyApi.addClientNote(id, text),
    onSuccess: () => qc.invalidateQueries({ queryKey: beautyKeys.client(id) }),
  });
}

export const useStaff = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.staff, queryFn: () => beautyApi.getStaff(), enabled });

export const useStaffProfile = (id: string) =>
  useQuery({ queryKey: beautyKeys.staffProfile(id), queryFn: () => beautyApi.getStaffProfile(id) });

export const useServices = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.services, queryFn: () => beautyApi.getServices(), enabled });

export const useServiceCategories = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.serviceCategories, queryFn: () => beautyApi.getServiceCategories(), enabled });

export function useSetServiceCategoryColor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, color }: { name: string; color: ServiceCategoryColor | null }) => beautyApi.setServiceCategoryColor(name, color),
    onSuccess: () => qc.invalidateQueries({ queryKey: beautyKeys.serviceCategories }),
  });
}

/**
 * Створення послуги з ціною, цінами закладів і призначенням майстрам (кілька запитів послідовно).
 * Кеш інвалідуємо й при частковому успіху (послугу вже створено) - `onSettled`.
 */
export function useCreateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ plan, progress }: { plan: ServiceCreatePlan; progress: CreateProgress }) => runCreateService(beautyApi, plan, progress),
    onSettled: (_d, _e, { progress }) => {
      if (!progress.serviceId) return;
      void qc.invalidateQueries({ queryKey: beautyKeys.services });
      void qc.invalidateQueries({ queryKey: beautyKeys.priceList });
      void qc.invalidateQueries({ queryKey: beautyKeys.staff });
      void qc.invalidateQueries({ queryKey: ["beauty", "service-costs"] });
      void qc.invalidateQueries({ queryKey: ["beauty", "service-cost"] });
    },
  });
}

/** Після зміни працівника оновлюємо і список, і профіль. */
function useInvalidateStaff() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: beautyKeys.staff });
}

export function useCreateStaff() {
  const invalidate = useInvalidateStaff();
  return useMutation({ mutationFn: (input: StaffCreateInput) => beautyApi.createStaff(input), onSuccess: invalidate });
}

export function useUpdateStaff(id: string) {
  const invalidate = useInvalidateStaff();
  return useMutation({ mutationFn: (input: StaffUpdateInput) => beautyApi.updateStaff(id, input), onSuccess: invalidate });
}

export function useSetStaffServices(id: string) {
  const invalidate = useInvalidateStaff();
  return useMutation({ mutationFn: (serviceIds: string[]) => beautyApi.setStaffServices(id, serviceIds), onSuccess: invalidate });
}

export function useSetStaffSchedule(id: string) {
  const invalidate = useInvalidateStaff();
  return useMutation({
    mutationFn: ({ locationId, workingHours }: { locationId: string; workingHours: WorkingHours }) =>
      beautyApi.setStaffSchedule(id, locationId, workingHours),
    onSuccess: invalidate,
  });
}

/** Токен запрошення живе лише в результаті мутації (не в кеші запитів). */
export function useInviteStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, email }: { id: string; email: string }) => beautyApi.inviteStaff(id, email),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["beauty", "staff-invites"] }),
  });
}

export const useStaffInvites = (staffId: string) =>
  useQuery({ queryKey: beautyKeys.staffInvites(staffId), queryFn: () => beautyApi.getStaffInvites(staffId) });

export function useRevokeInvite(staffId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (inviteId: string) => beautyApi.revokeInvite(inviteId),
    onSuccess: () => qc.invalidateQueries({ queryKey: beautyKeys.staffInvites(staffId) }),
  });
}

export const useAbsences = (q: { from: string; to: string; specialistId?: string }, enabled = true) =>
  useQuery({
    queryKey: beautyKeys.absences(q.from, q.to, q.specialistId),
    queryFn: () => beautyApi.getAbsences(q),
    enabled,
  });

function useInvalidateAbsences() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["beauty", "absences"] });
}

export function useCreateAbsence(specialistId: string) {
  const invalidate = useInvalidateAbsences();
  return useMutation({ mutationFn: (input: AbsenceInput) => beautyApi.createAbsence(specialistId, input), onSuccess: invalidate });
}

export function useApproveAbsence() {
  const invalidate = useInvalidateAbsences();
  return useMutation({ mutationFn: (id: string) => beautyApi.approveAbsence(id), onSuccess: invalidate });
}

export function useRejectAbsence() {
  const invalidate = useInvalidateAbsences();
  return useMutation({ mutationFn: (id: string) => beautyApi.rejectAbsence(id), onSuccess: invalidate });
}

export function useCancelAbsence() {
  const invalidate = useInvalidateAbsences();
  return useMutation({ mutationFn: (id: string) => beautyApi.cancelAbsence(id), onSuccess: invalidate });
}

export const usePriceList = () =>
  useQuery({ queryKey: beautyKeys.priceList, queryFn: () => beautyApi.getPriceList() });

export const usePromoPreview = (draft: PromoDraft) =>
  useQuery({
    queryKey: beautyKeys.promoPreview(draft),
    queryFn: () => beautyApi.previewPromotion(draft),
    placeholderData: keepPreviousData,
  });

export function useCreatePromotion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: PromoDraft) => beautyApi.createPromotion(draft),
    // Список акцій (вкладка «Акції») оновлюється після створення.
    onSuccess: () => qc.invalidateQueries({ queryKey: ["beauty", "marketing", "promotions"] }),
  });
}

export const useNetworkAnalytics = (q: AnalyticsQuery) =>
  useQuery({ queryKey: beautyKeys.network(q), queryFn: () => beautyApi.getNetworkAnalytics(q) });

export const useNetworkSeries = (q: Pick<AnalyticsQuery, "from" | "to">) =>
  useQuery({ queryKey: beautyKeys.networkSeries(q), queryFn: () => beautyApi.getNetworkSeries(q) });

export const useNetworkBreakdown = (q: AnalyticsQuery) =>
  useQuery({ queryKey: beautyKeys.networkBreakdown(q), queryFn: () => beautyApi.getNetworkBreakdown(q), placeholderData: keepPreviousData });

export const useLocationsAnalytics = (q: AnalyticsQuery) =>
  useQuery({ queryKey: beautyKeys.locationsAnalytics(q), queryFn: () => beautyApi.getLocationsAnalytics(q) });

export const useLocationBreakdown = (id: LocationId, q: Pick<AnalyticsQuery, "from" | "to">, enabled = true) =>
  useQuery({
    queryKey: beautyKeys.locationBreakdown(id, q),
    queryFn: () => beautyApi.getLocationBreakdown(id, q),
    enabled: enabled && id !== "",
  });

export const usePromotionAnalytics = (q: AnalyticsQuery) =>
  useQuery({ queryKey: beautyKeys.promoAnalytics(q), queryFn: () => beautyApi.getPromotionAnalytics(q) });

export const useChannels = () =>
  useQuery({ queryKey: beautyKeys.channels, queryFn: () => beautyApi.getChannels() });

function replaceChannel(list: ChannelConfig[] | undefined, next: ChannelConfig) {
  return list?.map((c) => (c.id === next.id ? next : c));
}

/** Зміна налаштувань каналу з optimistic-оновленням перемикачів. */
export function useUpdateChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: ChannelId; patch: ChannelPatch }) =>
      beautyApi.updateChannel(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: beautyKeys.channels });
      const prev = qc.getQueryData<ChannelConfig[]>(beautyKeys.channels);
      qc.setQueryData<ChannelConfig[]>(beautyKeys.channels, (list) =>
        list?.map((c) => {
          if (c.id !== id) return c;
          const { handoff, ...rest } = patch;
          return { ...c, ...rest, handoff: { ...c.handoff, ...handoff } };
        }),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(beautyKeys.channels, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: beautyKeys.channels }),
  });
}

/** `onDone` тут, а не в `mutate()`: спрацьовує й тоді, коли форма вже розмонтована. */
export function useConnectChannel(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: ChannelId; secret: string }) => beautyApi.connectChannel(input),
    onSuccess: (next) => {
      qc.setQueryData<ChannelConfig[]>(beautyKeys.channels, (l) => replaceChannel(l, next));
      onDone?.();
    },
  });
}

/** POST /channels/{id}/telegram/sync-commands: оновити меню команд Telegram-бота (§23.4). */
export function useSyncTelegramCommands() {
  return useMutation({ mutationFn: (id: ChannelId) => beautyApi.syncTelegramCommands(id) });
}

/** `onDone` тут, а не в `mutate()`: спрацьовує й тоді, коли форма вже розмонтована. */
export function useDisconnectChannel(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: ChannelId) => beautyApi.disconnectChannel(id),
    onSuccess: (next) => {
      qc.setQueryData<ChannelConfig[]>(beautyKeys.channels, (l) => replaceChannel(l, next));
      onDone?.();
    },
  });
}

export const useAiRequests = () =>
  useQuery({ queryKey: beautyKeys.aiRequests, queryFn: () => beautyApi.getAiRequests() });

export function useApproveAiRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => beautyApi.approveAiRequest(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: beautyKeys.aiRequests }),
  });
}

export const useAiChat = () =>
  useQuery({ queryKey: beautyKeys.aiChat, queryFn: () => beautyApi.getAiChat() });

export function useSendAiChatMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => beautyApi.sendAiChatMessage(text),
    onSuccess: () => qc.invalidateQueries({ queryKey: beautyKeys.aiChat }),
  });
}

export const useAiPromoPlan = (goal: PromoGoalId) =>
  useQuery({
    queryKey: beautyKeys.aiPlan(goal),
    queryFn: () => beautyApi.getAiPromoPlan(goal),
    placeholderData: keepPreviousData,
  });

export const useLaunchAiCampaign = () =>
  useMutation({
    mutationFn: (input: { goalId: PromoGoalId; segmentIds: string[]; text: string }) =>
      beautyApi.launchAiCampaign(input),
  });

// ---------- Налаштування ШІ (§20) ----------

export const useAiSettings = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.aiSettings, queryFn: () => beautyApi.getAiSettings(), enabled, retry: false });

/** Каталог моделей з цінами - лише з API; змінюється рідко. */
export const useAiModels = (enabled = true) =>
  useQuery({ queryKey: beautyKeys.aiModels, queryFn: () => beautyApi.getAiModels(), enabled, staleTime: 5 * 60_000 });

export const useAiUsage = (months = 6, enabled = true) =>
  useQuery({ queryKey: beautyKeys.aiUsage(months), queryFn: () => beautyApi.getAiUsage(months), enabled, retry: false });

export function useSaveAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AiSettingsInput) => beautyApi.saveAiSettings(input),
    onSuccess: ({ settings }) => {
      qc.setQueryData(beautyKeys.aiSettings, settings);
      void qc.invalidateQueries({ queryKey: ["beauty", "ai", "usage"] });
    },
  });
}

export function useSetAiKeySource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (keySource: AiKeySource) => beautyApi.setAiKeySource(keySource),
    onSuccess: (settings) => {
      qc.setQueryData(beautyKeys.aiSettings, settings);
      void qc.invalidateQueries({ queryKey: ["beauty", "ai", "usage"] });
    },
  });
}

/**
 * Дії з ключами провайдера. СВІДОМО без useMutation: змінні мутацій лишаються в MutationCache (gcTime), а повний ключ
 * не повинен потрапляти в жоден кеш React Query. Ключ живе лише в аргументі виклику; кеш інвалідовується без нього.
 */
export function useAiKeyActions() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: beautyKeys.aiSettings });
  }, [qc]);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, after = true): Promise<T> => {
      setBusy(true);
      try {
        const r = await fn();
        if (after) refresh();
        return r;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );
  return {
    busy,
    save: (input: AiKeySaveInput) => run(() => beautyApi.saveAiKey(input)),
    remove: (input: AiKeyDeleteInput) => run(() => beautyApi.deleteAiKey(input)),
    test: (provider: string, apiKey?: string) => run(() => beautyApi.testAiKey(provider, apiKey), false),
  };
}
