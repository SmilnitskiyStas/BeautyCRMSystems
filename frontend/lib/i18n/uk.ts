import { createTranslator } from "use-intl";
import calendar from "@/messages/uk/calendar.json";
import clients from "@/messages/uk/clients.json";
import services from "@/messages/uk/services.json";
import promos from "@/messages/uk/promos.json";
import legal from "@/messages/uk/legal.json";
import staff from "@/messages/uk/staff.json";
import team from "@/messages/uk/team.json";
import locations from "@/messages/uk/locations.json";
import settings from "@/messages/uk/settings.json";
import shell from "@/messages/uk/shell.json";
import inbox from "@/messages/uk/inbox.json";
import aiSettings from "@/messages/uk/aiSettings.json";
import campaigns from "@/messages/uk/campaigns.json";
import inventory from "@/messages/uk/inventory.json";
import productOrders from "@/messages/uk/productOrders.json";
import analytics from "@/messages/uk/analytics.json";
import plAnalytics from "@/messages/pl/analytics.json";
import type { Translator } from "./types";

const messages = { calendar, clients, services, promos, legal, staff, team, locations, settings, shell, inbox, aiSettings, campaigns, inventory, productOrders, analytics };

const plMessages = { analytics: plAnalytics };

/**
 * Український перекладач без React: значення за замовчуванням параметра `t` у чистій логіці (ADR-030 §2.6),
 * щоб тести й ще не мігровані екрани отримували той самий текст. Компоненти передають свій `useT`.
 */
export function ukT<N extends keyof typeof messages>(namespace: N): Translator<N> {
  return createTranslator({ locale: "uk", messages, namespace }) as unknown as Translator<N>;
}

/** Польський перекладач без React: лише для тестів чистої логіки. */
export function plT(namespace: "analytics"): Translator<"analytics"> {
  return createTranslator({ locale: "pl", messages: plMessages, namespace }) as unknown as Translator<"analytics">;
}
