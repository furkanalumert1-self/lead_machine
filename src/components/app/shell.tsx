"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LayoutDashboard, Archive, Users, Building2, Search, Upload, Globe, Brain, ClipboardCheck, Target, Send,
  MessageSquare, BarChart3, Workflow, Ban, Plug, History, Settings, Link2, Lightbulb, Bookmark, Gauge, ListChecks,
  Coins, RefreshCw, FlaskConical, ArrowRightLeft, ChevronDown, PanelLeftClose, PanelLeftOpen, Bell, Menu, X, Sun, Moon,
  Monitor, LogOut, UserRound, Languages,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DictKey } from "@/lib/i18n/dict";
import { Toaster } from "./toaster";

type Item = { href: string; key: DictKey; icon: React.ComponentType<{ size?: number; className?: string }> };
export const NAV: Array<{ key: DictKey; items: Item[] }> = [
  { key: "g_overview", items: [{ href: "/", key: "overview", icon: LayoutDashboard }] },
  { key: "g_campaign", items: [{ href: "/campaigns", key: "campaigns", icon: Archive }, { href: "/replies", key: "replies", icon: MessageSquare }, { href: "/analytics", key: "analytics", icon: BarChart3 }] },
  { key: "g_lead", items: [{ href: "/leads", key: "leads", icon: Users }, { href: "/companies", key: "companies", icon: Building2 }, { href: "/icp", key: "icp", icon: Target }, { href: "/review", key: "review", icon: ClipboardCheck }] },
  { key: "g_discovery", items: [{ href: "/audiences", key: "audiences", icon: Lightbulb }, { href: "/apollo", key: "apollo", icon: Link2 }, { href: "/searches", key: "searches", icon: Bookmark }, { href: "/leadmash", key: "leadmash", icon: Upload }, { href: "/discovery", key: "discovery_history", icon: Search }] },
  { key: "g_research", items: [{ href: "/research", key: "research", icon: Globe }, { href: "/research/jobs", key: "research_jobs", icon: FlaskConical }, { href: "/intelligence", key: "personalization", icon: Brain }, { href: "/products", key: "scoring", icon: Gauge }] },
  { key: "g_ops", items: [{ href: "/builder", key: "builder", icon: Send }, { href: "/review?tab=approved", key: "ready_leads", icon: ListChecks }, { href: "/builder/transfers", key: "transfer", icon: ArrowRightLeft }] },
  { key: "g_system", items: [{ href: "/automations", key: "automations", icon: Workflow }, { href: "/integrations", key: "integrations", icon: Plug }, { href: "/exclusions", key: "exclusions", icon: Ban }, { href: "/usage", key: "usage", icon: Coins }, { href: "/sync", key: "sync_history", icon: RefreshCw }, { href: "/jobs", key: "jobs", icon: History }, { href: "/settings", key: "settings", icon: Settings }] },
];

export type ShellProps = {
  labels: Record<DictKey, string>;
  email: string | null;
  products: Array<{ id: string; name: string }>;
  product: string | null;
  locale: "tr" | "en";
  theme: "light" | "dark" | "system";
  unread: number;
  actions: { setLanguage: (f: FormData) => Promise<void>; signOut: () => Promise<void>; setProduct: (f: FormData) => Promise<void> };
  children: React.ReactNode;
};

/** Active item: query-specific items first (e.g. /review?tab=approved), then the longest matching path prefix. */
function activeHrefFor(pathname: string, search: string): string | null {
  let best: string | null = null, len = -1;
  for (const i of NAV.flatMap((g) => g.items)) {
    const [p, q] = i.href.split("?");
    if (q) { if (pathname === p && search.includes(q)) return i.href; continue; }
    const hit = p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(p + "/");
    if (hit && p.length > len) { best = i.href; len = p.length; }
  }
  return best;
}

export function AppShell(props: ShellProps) {
  const { labels: L } = props;
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobile, setMobile] = React.useState(false);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [closedGroups, setClosedGroups] = React.useState<Set<string>>(new Set());

  React.useEffect(() => { try { setCollapsed(localStorage.getItem("cli_sidebar") === "1"); const g = localStorage.getItem("cli_groups"); if (g) setClosedGroups(new Set(JSON.parse(g))); } catch { /* storage unavailable */ } }, []);
  React.useEffect(() => { setPendingHref(null); setMobile(false); }, [pathname, search]);
  const toggleCollapsed = () => setCollapsed((c) => { try { localStorage.setItem("cli_sidebar", c ? "0" : "1"); } catch { /* ignore */ } return !c; });
  const toggleGroup = (k: string) => setClosedGroups((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); try { localStorage.setItem("cli_groups", JSON.stringify([...n])); } catch { /* ignore */ } return n; });

  const activeHref = pendingHref ?? activeHrefFor(pathname, search);
  const current = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.key }))).find((i) => i.href === activeHref);

  const sidebar = (isMobile: boolean) => (
    <aside className={cn("flex h-full flex-col bg-sidebar text-sidebar-foreground", isMobile ? "w-[264px]" : collapsed ? "w-[72px]" : "w-[256px]", "transition-[width] duration-200")}>
      <div className={cn("flex h-16 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4", collapsed && !isMobile && "justify-center px-0")}>
        <div className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-gradient-brand font-display text-base font-bold text-white shadow-sm">C</div>
        {(!collapsed || isMobile) && <div className="min-w-0"><div className="font-display text-[15px] font-bold leading-tight">Callypso</div><div className="text-[11px] text-sidebar-muted">Lead Intelligence</div></div>}
        {isMobile && <button aria-label={L.close} onClick={() => setMobile(false)} className="ml-auto rounded-md p-1.5 hover:bg-sidebar-hover"><X size={18} /></button>}
      </div>
      <nav className="sidebar-scroll flex-1 overflow-y-auto px-3 py-3" aria-label="Ana menü">
        {NAV.map((g) => {
          const open = collapsed && !isMobile ? true : !closedGroups.has(g.key) || g.items.some((i) => i.href === activeHref);
          return (
            <div key={g.key} className="mb-1.5">
              {(!collapsed || isMobile) ? (
                <button type="button" onClick={() => toggleGroup(g.key)} aria-expanded={open}
                  className="flex w-full items-center justify-between rounded-md px-2 pb-1 pt-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-sidebar-muted hover:text-sidebar-foreground">
                  {L[g.key]}<ChevronDown size={13} className={cn("transition-transform duration-150", !open && "-rotate-90")} />
                </button>
              ) : <div className="mx-3 my-2 border-t border-sidebar-border" />}
              {open && g.items.map((i) => {
                const active = i.href === activeHref;
                const Icon = i.icon;
                return (
                  <Link key={i.href} href={i.href} prefetch onClick={() => setPendingHref(i.href)} title={collapsed && !isMobile ? L[i.key] : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn("group mt-0.5 flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] transition-colors duration-150",
                      collapsed && !isMobile && "justify-center px-0",
                      active ? "bg-sidebar-active font-semibold text-white shadow-sm" : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground")}>
                    <Icon size={17} className="shrink-0" />{(!collapsed || isMobile) && <span className="truncate">{L[i.key]}</span>}
                    {active && pendingHref === i.href && (!collapsed || isMobile) && <span className="ml-auto size-1.5 animate-pulse rounded-full bg-white/80" aria-hidden />}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className={cn("border-t border-sidebar-border p-3", collapsed && !isMobile && "px-2")}>
        <div className={cn("flex items-center gap-2.5 rounded-[10px] bg-sidebar-2 p-2", collapsed && !isMobile && "justify-center p-1.5")}>
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold uppercase text-white">{(props.email ?? "?").slice(0, 1)}</div>
          {(!collapsed || isMobile) && <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{props.email}</div>
            <div className="mt-0.5 flex gap-3 text-[11px] text-sidebar-muted"><Link href="/settings" className="hover:text-sidebar-foreground">{L.settings}</Link>
              <form action={props.actions.signOut}><button className="hover:text-sidebar-foreground">{L.logout}</button></form></div></div>}
        </div>
        {!isMobile && <button type="button" onClick={toggleCollapsed} aria-label={collapsed ? L.expand : L.collapse}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-md py-1.5 text-[11px] text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground">
          {collapsed ? <PanelLeftOpen size={16} /> : <><PanelLeftClose size={16} />{L.collapse}</>}
        </button>}
      </div>
    </aside>
  );

  return (
    <div className="flex h-dvh overflow-hidden">
      <div className="hidden shrink-0 md:block">{sidebar(false)}</div>
      {mobile && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <div className="anim-fade absolute inset-0 bg-black/40" onClick={() => setMobile(false)} />
          <div className="anim-drawer absolute inset-y-0 left-0">{sidebar(true)}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar {...props} currentLabel={current ? L[current.key] : null} groupLabel={current ? L[current.group] : null} onMenu={() => setMobile(true)} onToggle={toggleCollapsed} collapsed={collapsed} />
        <main id="main" className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-8 md:py-7">{props.children}</div>
        </main>
      </div>
      <Toaster />
    </div>
  );
}

function Topbar(p: ShellProps & { currentLabel: string | null; groupLabel: string | null; onMenu: () => void; onToggle: () => void; collapsed: boolean }) {
  const { labels: L } = p;
  const router = useRouter();
  const [q, setQ] = React.useState("");
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur md:px-6">
      <button type="button" onClick={p.onMenu} aria-label={L.open_menu} className="rounded-md p-2 hover:bg-muted md:hidden"><Menu size={18} /></button>
      <button type="button" onClick={p.onToggle} aria-label={p.collapsed ? L.expand : L.collapse} className="hidden rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex">
        {p.collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
      </button>
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] lg:flex">
        <Link href="/" className="text-muted-foreground hover:text-foreground">Callypso</Link>
        {p.groupLabel && <><span className="text-muted-foreground/60">/</span><span className="text-muted-foreground">{p.groupLabel}</span></>}
        {p.currentLabel && <><span className="text-muted-foreground/60">/</span><span className="truncate font-semibold">{p.currentLabel}</span></>}
      </nav>
      <form role="search" className="ml-auto flex min-w-0 max-w-md flex-1 items-center" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`); }}>
        <label className="relative w-full">
          <span className="sr-only">{L.search}</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L.search_placeholder}
            className="h-9 w-full rounded-[10px] border border-border bg-background pl-9 pr-3 text-[13px] outline-none transition-[border-color,box-shadow] focus:border-accent focus:ring-[3px] focus:ring-accent/20" />
        </label>
      </form>
      <form action={p.actions.setProduct} className="hidden lg:block">
        <label className="sr-only" htmlFor="product-select">{L.col_product}</label>
        <select id="product-select" name="product" defaultValue={p.product ?? ""} onChange={(e) => e.currentTarget.form?.requestSubmit()}
          className="h-9 max-w-44 rounded-[10px] border border-border bg-card px-2.5 text-[13px] outline-none focus:border-accent">
          <option value="">{L.all_products}</option>
          {p.products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </form>
      <NotificationBell labels={L} unread={p.unread} />
      <ThemeToggle labels={L} initial={p.theme} />
      <form action={p.actions.setLanguage}>
        <input type="hidden" name="lang" value={p.locale === "tr" ? "en" : "tr"} />
        <button aria-label={L.language} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">
          <Languages size={15} />{p.locale === "tr" ? "TR" : "EN"}
        </button>
      </form>
      <UserMenu labels={L} email={p.email} signOut={p.actions.signOut} />
    </header>
  );
}

function usePopover() {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return { open, setOpen, ref };
}

type Note = { id: string; title: string; body: string | null; level: string; created_at: string };
function NotificationBell({ labels: L, unread }: { labels: Record<DictKey, string>; unread: number }) {
  const { open, setOpen, ref } = usePopover();
  const [items, setItems] = React.useState<Note[] | null>(null);
  const [count, setCount] = React.useState(unread);
  React.useEffect(() => setCount(unread), [unread]);
  const load = React.useCallback(async () => {
    const r = await fetch("/api/notifications", { cache: "no-store" });
    if (r.ok) setItems((await r.json()).items);
  }, []);
  const markAll = async () => { await fetch("/api/notifications", { method: "POST" }); setCount(0); setItems((i) => i?.map((x) => x) ?? null); await load(); };
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-label={`${L.notifications} (${count})`} aria-expanded={open} onClick={() => { setOpen(!open); if (!open) load(); }}
        className="relative grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
        <Bell size={17} />{count > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-error px-1 text-[9px] font-bold text-white tabular">{count > 9 ? "9+" : count}</span>}
      </button>
      {open && (
        <div className="anim-up absolute right-0 top-11 z-40 w-[min(360px,90vw)] rounded-[14px] border border-border bg-popover p-2 shadow-pop">
          <div className="flex items-center justify-between px-2 py-1.5"><div className="font-display text-sm font-semibold">{L.notifications}</div>
            {count > 0 && <button onClick={markAll} className="text-xs text-accent-foreground hover:underline">{L.mark_all_read}</button>}</div>
          <div className="max-h-80 overflow-y-auto">
            {items === null ? <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-10" />)}</div>
              : !items.length ? <div className="p-4 text-center text-sm text-muted-foreground">{L.no_notifications}</div>
              : items.map((n) => (
                <div key={n.id} className="rounded-[10px] px-2.5 py-2 hover:bg-muted">
                  <div className="flex items-center gap-2 text-[13px] font-medium"><span className={cn("size-2 rounded-full", n.level === "warn" ? "bg-warning" : n.level === "error" ? "bg-error" : "bg-primary")} aria-hidden />{n.title}</div>
                  {n.body && <div className="mt-0.5 pl-4 text-xs text-muted-foreground">{n.body}</div>}
                  <div className="mt-0.5 pl-4 text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString()}</div>
                </div>))}
          </div>
        </div>
      )}
    </div>
  );
}

function ThemeToggle({ labels: L, initial }: { labels: Record<DictKey, string>; initial: "light" | "dark" | "system" }) {
  const [theme, setTheme] = React.useState(initial);
  const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
  const apply = () => {
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
    if (next === "system") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", next);
    setTheme(next);
  };
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label = theme === "light" ? L.theme_light : theme === "dark" ? L.theme_dark : L.theme_system;
  return <button type="button" onClick={apply} aria-label={`${L.theme}: ${label}`} title={`${L.theme}: ${label}`} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><Icon size={17} /></button>;
}

function UserMenu({ labels: L, email, signOut }: { labels: Record<DictKey, string>; email: string | null; signOut: () => Promise<void> }) {
  const { open, setOpen, ref } = usePopover();
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-label={L.account} aria-expanded={open} onClick={() => setOpen(!open)}
        className="grid size-9 place-items-center rounded-full bg-gradient-brand text-xs font-bold uppercase text-white ring-2 ring-transparent transition hover:ring-accent/30">{(email ?? "?").slice(0, 1)}</button>
      {open && (
        <div className="anim-up absolute right-0 top-11 z-40 w-60 rounded-[14px] border border-border bg-popover p-1.5 shadow-pop">
          <div className="truncate px-2.5 py-2 text-xs text-muted-foreground">{email}</div>
          <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] hover:bg-muted"><UserRound size={15} />{L.account}</Link>
          <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] hover:bg-muted"><Settings size={15} />{L.settings}</Link>
          <form action={signOut}><button className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] text-error hover:bg-error-soft"><LogOut size={15} />{L.logout}</button></form>
        </div>
      )}
    </div>
  );
}
