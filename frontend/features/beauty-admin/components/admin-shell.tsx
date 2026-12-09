"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, Suspense, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthGate, useAuth } from "@/features/beauty-auth/components/auth-provider";
import { BusinessSwitcher } from "@/features/beauty-auth/components/business-switcher";
import { canUseAi, canUseInbox, canUseMarketing, canViewInventory, navFor, navGroupsFor, type NavItem } from "@/features/beauty-auth/permissions";
import { LanguageSwitcher, useT } from "@/lib/i18n";
import { useAiPanel } from "../hooks/use-ai-panel";
import { useNeedsReplyCount } from "../hooks/use-inbox";
import { useMarketingAvailability } from "../hooks/use-marketing";
import { useUnreadAlertCount } from "../hooks/use-staff-alerts";
import { alertBadgeText } from "../inventory/logic";
import { aiContextFor } from "./ai-contexts";
import { FeedbackDialog } from "./feedback-dialog";
import { Icon, iconForHref } from "./icons";
import { NetworkCurrency } from "./network-currency";
import { TopBar } from "./top-bar";
import { SecondaryButton } from "./ui";

function isActive(pathname: string, href: string) {
  if (href === "/beauty") return pathname === "/beauty";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Бейдж «потрібна відповідь» біля пункту «Розмови» (§22.11): число для зору, повний підпис для скрінрідера. */
function InboxBadge() {
  const t = useT("nav");
  const { user } = useAuth();
  const count = useNeedsReplyCount(canUseInbox(user)).data ?? 0;
  if (count <= 0) return null;
  return (
    <span data-testid="inbox-badge" className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-(--secondary) px-1.5 text-[13px] font-bold text-white">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{t("needsReply", { count })}</span>
    </span>
  );
}

/**
 * Бейдж непрочитаних сповіщень складу біля пункту «Склад» (§32.19): опитування 30 с лише коли модуль `beauty_inventory`
 * увімкнено і є `inventory.view` (`canViewInventory`); `module_disabled` від сервера - бейдж не показується.
 */
export function InventoryBadge() {
  const t = useT("nav");
  const { user } = useAuth();
  const count = useUnreadAlertCount(canViewInventory(user)).data ?? 0;
  if (count <= 0) return null;
  return (
    <span data-testid="inventory-badge" className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-(--secondary) px-1.5 text-[13px] font-bold text-white">
      <span aria-hidden="true">{alertBadgeText(count)}</span>
      <span className="sr-only">{t("inventoryAlerts", { count: count > 99 ? t("over99") : count })}</span>
    </span>
  );
}

/** Підсумковий індикатор на заголовку згорнутого блоку, що містить «Розмови». */
function InboxDot() {
  const t = useT("nav");
  const { user } = useAuth();
  const count = useNeedsReplyCount(canUseInbox(user)).data ?? 0;
  if (count <= 0) return null;
  return (
    <span data-testid="inbox-group-dot" className="ml-2 inline-flex size-2.5 rounded-full bg-(--secondary)">
      <span className="sr-only">{t("needsReply", { count })}</span>
    </span>
  );
}

/** Індикатор на заголовку згорнутого блоку, що містить «Склад». */
function InventoryDot() {
  const t = useT("nav");
  const { user } = useAuth();
  const count = useUnreadAlertCount(canViewInventory(user)).data ?? 0;
  if (count <= 0) return null;
  return (
    <span data-testid="inventory-group-dot" className="ml-2 inline-flex size-2.5 rounded-full bg-(--secondary)">
      <span className="sr-only">{t("inventoryAlerts", { count: count > 99 ? t("over99") : count })}</span>
    </span>
  );
}

const STORAGE_KEY = "beauty-nav-collapsed";

let memoryRaw: string | null = null; // лише коли localStorage недоступний
const listeners = new Set<() => void>();

function readRaw(): string {
  try {
    return memoryRaw ?? window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return memoryRaw ?? "";
  }
}

function parseCollapsed(raw: string): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeCollapsed(ids: string[]) {
  const raw = JSON.stringify(ids);
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
    memoryRaw = null;
  } catch {
    memoryRaw = raw;
    /* сховище недоступне - стан живе лише в пам'яті */
  }
  listeners.forEach((l) => l());
}

function subscribeCollapsed(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const t = useT("nav");
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`t-label-lg flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 no-underline transition-all ${active ? "bg-(--primary-container) text-(--on-primary-container)" : "text-(--on-surface-variant) hover:bg-(--surface-container-high) hover:text-(--ink)"}`}
    >
      <Icon name={iconForHref(item.href)} size={20} />
      <span>{t(item.labelKey)}</span>
      {item.href === "/beauty/inbox" ? <InboxBadge /> : null}
      {item.href === "/beauty/inventory" ? <InventoryBadge /> : null}
    </Link>
  );
}

function NavGroupSection({
  id,
  label,
  items,
  pathname,
  collapsed,
  onToggle,
}: {
  id: string;
  label: string;
  items: NavItem[];
  pathname: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const uid = useId();
  const hasActive = items.some((n) => isActive(pathname, n.href));
  const expanded = hasActive || !collapsed;
  const panelId = `${uid}-nav-${id}`;
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          if (!hasActive) onToggle();
        }}
        className="t-label-sm flex min-h-9 w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-4 text-left tracking-wider text-(--outline) uppercase hover:bg-(--surface-container-high)"
      >
        <span className="flex items-center">
          {label}
          {!expanded && items.some((n) => n.href === "/beauty/inbox") ? <InboxDot /> : null}
          {!expanded && items.some((n) => n.href === "/beauty/inventory") ? <InventoryDot /> : null}
        </span>
        <span aria-hidden="true" className={`transition-transform ${expanded ? "rotate-90" : ""}`}>
          ›
        </span>
      </button>
      <div id={panelId} hidden={!expanded} className="flex flex-col gap-1">
        {items.map((n) => (
          <NavLink key={n.href} item={n} pathname={pathname} />
        ))}
      </div>
    </div>
  );
}

const WIDE_QUERY = "(min-width: 1024px)"; // lg: Tailwind
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function subscribeWide(cb: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** true - широкий екран (постійний sidebar). Без matchMedia (SSR, jsdom) вважаємо екран широким. */
function useIsWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  );
}

/** Кнопка «Меню» у шапці вузького екрана; індикатор «потрібна відповідь» видно й коли меню закрите. */
function MenuButton({
  open,
  panelId,
  onClick,
  buttonRef,
}: {
  open: boolean;
  panelId: string;
  onClick: () => void;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const t = useT("nav");
  const { user } = useAuth();
  const count = useNeedsReplyCount(canUseInbox(user)).data ?? 0;
  return (
    <SecondaryButton ref={buttonRef} aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId} onClick={onClick}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
      {t("menu")}
      {count > 0 ? (
        <span data-testid="menu-button-dot" className="inline-flex size-2.5 rounded-full bg-(--secondary)">
          <span className="sr-only">{t("needsReply", { count })}</span>
        </span>
      ) : null}
    </SecondaryButton>
  );
}

export function SideNav() {
  const t = useT("nav");
  const tAuth = useT("auth");
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const wide = useIsWide();
  const [open, setOpen] = useState(false);
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    setOpen(false);
  }
  const drawer = !wide && open;
  const panelId = useId();
  const menuBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // Меню відкрите: фокус у панель, скрол сторінки заблоковано, Esc закриває; при закритті фокус - на кнопку «Меню».
  useEffect(() => {
    if (!drawer) return;
    const button = menuBtn.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      if (button && document.contains(button)) button.focus();
    };
  }, [drawer]);

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!drawer || e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  // Без збереженого вибору (перший вхід) усі групи згорнуті; група з поточною сторінкою все одно розгорнута (hasActive).
  const collapsedRaw = useSyncExternalStore(subscribeCollapsed, readRaw, () => "");
  const collapsedIds = useMemo(() => parseCollapsed(collapsedRaw), [collapsedRaw]);
  // §26.11.1: розсилки вимкнено (`marketing_disabled` / `module_disabled`) - пункт меню не показуємо.
  const marketing = useMarketingAvailability(canUseMarketing(user));
  // Меню за правами (§30.8); короткий перелік (майстер) показуємо плоским списком без заголовків груп.
  const visible = (n: NavItem) => !(n.href === "/beauty/campaigns" && marketing.disabled);
  const items = navFor(user).filter(visible);
  const isSpecialist = items.length <= 4;
  const flat = isSpecialist ? items : [];
  const groups = isSpecialist
    ? []
    : navGroupsFor(user)
        .map((g) => ({ ...g, items: g.items.filter(visible) }))
        .filter((g) => g.items.length > 0);
  const noChoice = collapsedRaw === "";
  const isCollapsed = (id: string) => noChoice || collapsedIds.includes(id);
  const toggle = (id: string) => {
    const base = noChoice ? groups.map((g) => g.id) : collapsedIds;
    writeCollapsed(base.includes(id) ? base.filter((x) => x !== id) : [...base, id]);
  };
  const Panel = drawer ? "div" : "nav";
  const panelProps = drawer
    ? ({ role: "dialog", "aria-modal": true } as const)
    : {};
  return (
    <>
    <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-(--line) bg-(--surface-low) px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:hidden">
      <span className="beauty-display text-lg font-semibold text-(--ink)">Beauty Lab</span>
      <MenuButton open={drawer} panelId={panelId} buttonRef={menuBtn} onClick={() => setOpen((v) => !v)} />
    </header>
    {drawer ? (
      <div aria-hidden="true" data-testid="menu-backdrop" onClick={() => setOpen(false)} className="beauty-backdrop-in fixed inset-0 z-40 bg-black/50" />
    ) : null}
    {wide || drawer ? (
    <Panel
      id={panelId}
      ref={panel as React.RefObject<never>}
      aria-label={t("mainMenu")}
      {...panelProps}
      onKeyDown={onPanelKeyDown}
      onClick={(e) => {
        if (drawer && (e.target as HTMLElement).closest("a[href]")) setOpen(false);
      }}
      className={
        drawer
          ? "beauty-drawer-in fixed inset-y-0 left-0 z-50 flex w-[min(86vw,320px)] flex-col gap-1 overflow-y-auto overscroll-contain bg-(--surface-low) px-5 py-7 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_40px_rgba(29,27,25,0.35)]"
          : "flex flex-none flex-col gap-1 bg-(--surface-low) px-4 pb-0 shadow-(--shadow-soft) max-lg:hidden lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:overflow-y-auto"
      }
    >
      <div className="mb-2 flex h-16 flex-none items-center justify-between gap-3 px-2">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-(--primary-container) text-white">
            <Icon name="leaf" size={20} />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="t-title-md leading-none tracking-tight text-(--ink)">Beauty Lab</span>
            <span className="t-label-sm tracking-widest text-(--accent) uppercase">Salon CRM</span>
          </span>
        </div>
        {drawer ? (
          <SecondaryButton ref={closeBtn} onClick={() => setOpen(false)}>
            {t("close")}
          </SecondaryButton>
        ) : null}
      </div>
      {isSpecialist ? null : (
        <SecondaryButton href="/book" className="mb-2 w-full">
          {t("newBooking")}
        </SecondaryButton>
      )}
      {flat.map((n) => (
        <NavLink key={n.href} item={n} pathname={pathname} />
      ))}
      {groups.map((g) => (
        <NavGroupSection
          key={g.id}
          id={g.id}
          label={t(g.labelKey)}
          items={g.items}
          pathname={pathname}
          collapsed={isCollapsed(g.id)}
          onToggle={() => toggle(g.id)}
        />
      ))}
      <div className="mt-auto flex flex-col gap-2 pb-4">
        <BusinessSwitcher />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(false);
            setFeedbackOpen(true);
          }}
          className="t-label-lg min-h-10 cursor-pointer rounded-lg border-0 bg-transparent px-4 py-2 text-left text-(--on-surface-variant) transition-all hover:bg-(--surface-container-high) hover:text-(--ink)"
        >
          {t("feedback")}
        </button>
        <LanguageSwitcher />
        <div className="flex items-center justify-between gap-2 rounded-xl bg-(--surface-container) p-4">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-full bg-(--accent) text-white">
              <Icon name="user" size={18} />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="t-label-md truncate leading-tight text-(--ink)">{user.fullName}</span>
              <span className="t-label-sm text-(--on-surface-variant)">{tAuth.has(`roles.${user.role}`) ? tAuth(`roles.${user.role}` as "roles.owner") : user.role}</span>
            </div>
          </div>
          <button
            type="button"
            disabled={leaving}
            aria-label={leaving ? tAuth("loggingOut") : tAuth("logout")}
            onClick={() => {
              setLeaving(true);
              void logout();
            }}
            className="flex-none cursor-pointer border-0 bg-transparent p-1 text-(--on-surface-variant) transition-colors hover:text-(--secondary) disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Icon name="logout" size={20} />
          </button>
        </div>
      </div>
    </Panel>
    ) : null}
    {feedbackOpen ? <FeedbackDialog onClose={() => setFeedbackOpen(false)} /> : null}
    </>
  );
}

function AiFab() {
  const { user } = useAuth();
  if (!canUseAi(user)) return null;
  return <AiFabPanel />;
}

function AiFabPanel() {
  const t = useT("nav");
  const pathname = usePathname();
  const { open, toggle, close } = useAiPanel();
  const ctx = aiContextFor(pathname, useT("aiSettings"));
  const [question, setQuestion] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const panelId = useId();
  const inputId = useId();

  // Закриваємо при зміні екрана.
  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <div className="fixed right-6 bottom-6 z-50 flex flex-col items-end gap-3">
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={t("ai.title")}
          className="flex max-h-[calc(100vh-120px)] w-[340px] max-w-[calc(100vw-48px)] flex-col overflow-y-auto rounded-[20px] bg-white shadow-[0_12px_40px_rgba(30,27,46,0.28)]"
        >
          <div className="flex flex-col gap-0.5 bg-(--ink) px-4 py-3.5 text-white">
            <span className="beauty-display text-[15px] font-semibold">{t("ai.title")}</span>
            <span className="text-xs text-[#D9D4E4]">{t("ai.analyzing", { title: ctx.title })}</span>
          </div>
          <div className="flex flex-col gap-2.5 px-4 py-3.5">
            <div className="rounded-xl bg-(--tint) px-3 py-2.5 text-[13px] leading-snug">
              <strong>{ctx.insight.heading}</strong>
              <br />
              {ctx.insight.body}
            </div>
            <div className="max-w-[85%] self-end rounded-[14px] bg-(--accent) px-3 py-2 text-[13px] text-white">{ctx.question}</div>
            <div className="max-w-[90%] self-start rounded-[14px] bg-(--page) px-3 py-2 text-[13px] leading-snug">{ctx.answer}</div>
            {sent ? (
              <div role="status" className="self-end rounded-[14px] bg-(--accent) px-3 py-2 text-[13px] text-white">
                {sent}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {ctx.links.map((l) => (
                <SecondaryButton key={l.href} href={l.href}>
                  {l.label}
                </SecondaryButton>
              ))}
            </div>
          </div>
          <form
            className="flex gap-2 border-t border-(--line) px-3 py-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!question.trim()) return;
              setSent(question.trim());
              setQuestion("");
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              {t("ai.questionLabel")}
            </label>
            <input
              id={inputId}
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t("ai.placeholder")}
              className="h-11 min-w-0 flex-1 rounded-[22px] border border-(--line-strong) px-3.5 text-sm"
            />
            <button type="submit" aria-label={t("ai.send")} className="flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-(--accent) p-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          </form>
        </div>
      ) : null}
      <button
        type="button"
        aria-label={open ? t("ai.closeAssistant") : t("ai.openAssistant")}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        className="flex size-[60px] cursor-pointer items-center justify-center rounded-full border-0 bg-(--accent) p-0 shadow-[0_8px_24px_rgba(30,27,46,0.35)]"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
          <path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
        </svg>
      </button>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <AuthGate>
          <div className="flex min-h-screen flex-col lg:flex-row">
            <SideNav />
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar />
              <main className="flex min-w-0 flex-1 flex-col gap-6 px-5 py-8 sm:px-8">
                <NetworkCurrency>{children}</NetworkCurrency>
              </main>
            </div>
            <AiFab />
          </div>
        </AuthGate>
      </Suspense>
    </QueryClientProvider>
  );
}
