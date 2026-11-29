import type { SVGProps } from "react";

export type IconName = "dashboard" | "calendar" | "chat" | "phone" | "clients" | "place" | "staff" | "service" | "promo" | "mail" | "box" | "chart" | "sparkle" | "channel" | "settings" | "team" | "bell" | "search" | "plus" | "logout" | "leaf" | "card" | "chevron-left" | "chevron-right" | "alert" | "filter" | "register" | "chevron-down" | "more" | "bed" | "bolt" | "plus-circle" | "user" | "star" | "download" | "trend-up";

const PATHS: Record<IconName, string> = {
  dashboard: "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
  calendar: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4",
  chat: "M4 5h16v11H9l-5 4z",
  phone: "M6 4h4l2 5-2.5 1.5a11 11 0 0 0 4 4L15 12l5 2v4a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z",
  clients: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-4 3.5-6 8-6s8 2 8 6",
  place: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  staff: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 19c0-3 2.5-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 14c2 .7 4 2.2 4 5",
  service: "M4 8h16v12H4zM8 8V5h8v3M4 13h16",
  promo: "M4 12l8-8h8v8l-8 8zM15 9h.01",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  box: "M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  channel: "M4 5h16v10H12l-4 4v-4H4z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 .5-1.5-1L15 4h-4l-.5 2.5-1.5 1L7 7l-2 4 2 1v2l-2 1 2 4 2-.5 1.5 1L11 22h4l.5-2.5 1.5-1 2 .5 2-4-2-1z",
  team: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  leaf: "M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l8-8",
  card: "M3 6h18v12H3zM3 10h18",
  "chevron-left": "M15 5l-7 7 7 7",
  "chevron-right": "M9 5l7 7-7 7",
  alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
  filter: "M4 7h16M7 12h10M10 17h4",
  register: "M6 4h12v6H6zM4 10h16v10H4zM9 14h6",
  "chevron-down": "M5 9l7 7 7-7",
  more: "M12 5h.01M12 12h.01M12 19h.01",
  bed: "M3 6v14M3 16h18v4M21 16v-4a3 3 0 0 0-3-3H10v7M6.5 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  "plus-circle": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-3.5 3-5 7-5s7 1.5 7 5",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  "trend-up": "M3 17l6-6 4 4 8-8M15 7h6v6",
  star: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z",
};

const BY_HREF: Record<string, IconName> = {
  "/beauty": "dashboard",
  "/beauty/calendar": "calendar",
  "/beauty/inbox": "chat",
  "/beauty/calls": "phone",
  "/beauty/clients": "clients",
  "/beauty/locations": "place",
  "/beauty/staff": "staff",
  "/beauty/services": "service",
  "/beauty/promos": "promo",
  "/beauty/campaigns": "mail",
  "/beauty/inventory": "box",
  "/beauty/analytics": "chart",
  "/beauty/ai": "sparkle",
  "/beauty/channels": "channel",
  "/beauty/settings": "settings",
  "/beauty/team": "team",
};

export const iconForHref = (href: string): IconName => BY_HREF[href] ?? "dashboard";

/** Декоративна іконка (aria-hidden); колір береться з currentColor. */
export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}
