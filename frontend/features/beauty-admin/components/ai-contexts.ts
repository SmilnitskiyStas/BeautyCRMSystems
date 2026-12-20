import type { Translator } from "@/lib/i18n";
import type { AiScreenContext } from "../types";

/** Контекст плаваючого AI залежно від екрана (перший збіг за префіксом). У проді — відповідь `/ai/...`. */
const CONTEXTS = [
  { prefix: "/beauty/calendar", id: "calendar", links: ["/beauty/clients/oc", "/beauty/ai"] },
  { prefix: "/beauty/clients", id: "clients", links: ["/beauty/ai"] },
  { prefix: "/beauty/staff", id: "staff", links: ["/beauty/calendar"] },
  { prefix: "/beauty/promos", id: "promos", links: ["/beauty/ai"] },
  { prefix: "/beauty/analytics", id: "analytics", links: ["/beauty/promos"] },
  { prefix: "/beauty/ai", id: "ai", links: ["/beauty/calendar"] },
  { prefix: "/beauty/channels", id: "channels", links: [] },
  { prefix: "/beauty", id: "overview", links: ["/beauty/ai", "/beauty/calendar"] },
] as const;

export function aiContextFor(pathname: string, t: Translator<"aiSettings">): AiScreenContext {
  const { id, links } = CONTEXTS.find((c) => pathname === c.prefix || pathname.startsWith(`${c.prefix}/`)) ?? CONTEXTS[CONTEXTS.length - 1];
  const text = (field: string) => t(`context.${id}.${field}` as "context.overview.title");
  return {
    title: text("title"),
    insight: { heading: text("heading"), body: text("body") },
    question: text("question"),
    answer: text("answer"),
    links: links.map((href, i) => ({ label: text(`link${i + 1}`), href })),
  };
}
