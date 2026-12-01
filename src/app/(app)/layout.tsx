import Link from "next/link";
import { requireSession, ensureDefaults } from "@/lib/session";
import { getT } from "@/lib/i18n";
import { setLanguage, signOut } from "./actions";
import {
  LayoutDashboard, Archive, Users, Building2, Search, Upload, Globe, Brain, ClipboardCheck, Target, Send,
  MessageSquare, BarChart3, Workflow, Ban, Plug, History, Package, Link2, Lightbulb, Bookmark, Gauge, ListChecks, Coins, RefreshCw, FlaskConical, ArrowRightLeft,
} from "lucide-react";

type Key = Parameters<Awaited<ReturnType<typeof getT>>["t"]>[0];
const GROUPS: Array<[Key, Array<[string, Key, typeof LayoutDashboard]>]> = [
  ["g_overview", [["/", "overview", LayoutDashboard]]],
  ["g_campaign", [["/campaigns", "campaigns", Archive], ["/replies", "replies", MessageSquare], ["/analytics", "analytics", BarChart3]]],
  ["g_lead", [["/companies", "companies", Building2], ["/leads", "leads", Users], ["/icp", "icp", Target], ["/review", "review", ClipboardCheck]]],
  ["g_discovery", [["/audiences", "audiences", Lightbulb], ["/apollo", "apollo", Link2], ["/searches", "searches", Bookmark], ["/leadmash", "leadmash", Upload], ["/discovery", "discovery_history", Search]]],
  ["g_research", [["/research", "research", Globe], ["/research#jobs", "research_jobs", FlaskConical], ["/intelligence", "personalization", Brain], ["/products#scoring", "scoring", Gauge]]],
  ["g_ops", [["/builder", "builder", Send], ["/review?tab=approved", "ready_leads", ListChecks], ["/builder#transfers", "transfer", ArrowRightLeft]]],
  ["g_system", [["/automations", "automations", Workflow], ["/exclusions", "exclusions", Ban], ["/usage", "usage", Coins], ["/integrations", "integrations", Plug], ["/sync", "sync_history", RefreshCw], ["/jobs", "jobs", History], ["/products", "settings", Package]]],
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requireSession();
  await ensureDefaults();
  const { t, locale } = await getT();
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-card md:flex">
        <div className="px-4 py-4">
          <div className="text-sm font-semibold">Callypso</div>
          <div className="text-xs text-muted-foreground">Lead Intelligence</div>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {GROUPS.map(([g, items]) => (
            <div key={g} className="mb-2">
              <div className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">{t(g)}</div>
              {items.map(([href, key, Icon]) => (
                <Link key={href} href={href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                  <Icon size={15} /> {t(key)}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-border p-3 text-xs">
          <div className="truncate text-muted-foreground">{email}</div>
          <div className="mt-2 flex items-center justify-between">
            <form action={setLanguage}>
              <input type="hidden" name="lang" value={locale === "tr" ? "en" : "tr"} />
              <button className="underline">{locale === "tr" ? "English" : "Türkçe"}</button>
            </form>
            <form action={signOut}><button className="underline">{t("logout")}</button></form>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex gap-2 overflow-x-auto border-b border-border bg-card px-4 py-2 md:hidden">
          {GROUPS.flatMap(([, items]) => items).map(([href, key]) => <Link key={href} href={href} className="whitespace-nowrap text-xs text-muted-foreground">{t(key)}</Link>)}
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
