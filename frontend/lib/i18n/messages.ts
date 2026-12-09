import ukAuth from "@/messages/uk/auth.json";
import ukCommon from "@/messages/uk/common.json";
import ukErrors from "@/messages/uk/errors.json";
import ukLegal from "@/messages/uk/legal.json";
import ukNav from "@/messages/uk/nav.json";
import ukCalendar from "@/messages/uk/calendar.json";
import ukClients from "@/messages/uk/clients.json";
import ukServices from "@/messages/uk/services.json";
import ukPromos from "@/messages/uk/promos.json";
import ukStaff from "@/messages/uk/staff.json";
import ukTeam from "@/messages/uk/team.json";
import ukLocations from "@/messages/uk/locations.json";
import ukSettings from "@/messages/uk/settings.json";
import ukOnboarding from "@/messages/uk/onboarding.json";
import ukShell from "@/messages/uk/shell.json";
import ukInbox from "@/messages/uk/inbox.json";
import ukChannels from "@/messages/uk/channels.json";
import ukCalls from "@/messages/uk/calls.json";
import ukReminders from "@/messages/uk/reminders.json";
import ukAiSettings from "@/messages/uk/aiSettings.json";
import ukCampaigns from "@/messages/uk/campaigns.json";
import plCampaigns from "@/messages/pl/campaigns.json";
import plAuth from "@/messages/pl/auth.json";
import plCommon from "@/messages/pl/common.json";
import plErrors from "@/messages/pl/errors.json";
import plLegal from "@/messages/pl/legal.json";
import plNav from "@/messages/pl/nav.json";
import plCalendar from "@/messages/pl/calendar.json";
import plClients from "@/messages/pl/clients.json";
import plServices from "@/messages/pl/services.json";
import plPromos from "@/messages/pl/promos.json";
import plStaff from "@/messages/pl/staff.json";
import plTeam from "@/messages/pl/team.json";
import plLocations from "@/messages/pl/locations.json";
import plSettings from "@/messages/pl/settings.json";
import plOnboarding from "@/messages/pl/onboarding.json";
import plShell from "@/messages/pl/shell.json";
import plInbox from "@/messages/pl/inbox.json";
import plChannels from "@/messages/pl/channels.json";
import plCalls from "@/messages/pl/calls.json";
import plReminders from "@/messages/pl/reminders.json";
import plAiSettings from "@/messages/pl/aiSettings.json";
import ukInventory from "@/messages/uk/inventory.json";
import ukProductOrders from "@/messages/uk/productOrders.json";
import plInventory from "@/messages/pl/inventory.json";
import plProductOrders from "@/messages/pl/productOrders.json";
import ukAnalytics from "@/messages/uk/analytics.json";
import ukOverview from "@/messages/uk/overview.json";
import plAnalytics from "@/messages/pl/analytics.json";
import plOverview from "@/messages/pl/overview.json";
import type { Locale } from "./config";

/** Лише серверний код і тести: клієнт отримує словники активної локалі через провайдер. */
const uk = { common: ukCommon, nav: ukNav, auth: ukAuth, errors: ukErrors, legal: ukLegal, calendar: ukCalendar, clients: ukClients, services: ukServices, promos: ukPromos, staff: ukStaff, team: ukTeam, locations: ukLocations, settings: ukSettings, onboarding: ukOnboarding, shell: ukShell, inbox: ukInbox, channels: ukChannels, calls: ukCalls, reminders: ukReminders, aiSettings: ukAiSettings, campaigns: ukCampaigns, inventory: ukInventory, productOrders: ukProductOrders, analytics: ukAnalytics, overview: ukOverview };

/** `uk` - джерело типів: ключ, якого немає в pl, ламає `tsc`. */
const pl: typeof uk = { common: plCommon, nav: plNav, auth: plAuth, errors: plErrors, legal: plLegal, calendar: plCalendar, clients: plClients, services: plServices, promos: plPromos, staff: plStaff, team: plTeam, locations: plLocations, settings: plSettings, onboarding: plOnboarding, shell: plShell, inbox: plInbox, channels: plChannels, calls: plCalls, reminders: plReminders, aiSettings: plAiSettings, campaigns: plCampaigns, inventory: plInventory, productOrders: plProductOrders, analytics: plAnalytics, overview: plOverview };

export const MESSAGES = { uk, pl } as const;

export function getMessages(locale: Locale): typeof uk {
  return MESSAGES[locale];
}
