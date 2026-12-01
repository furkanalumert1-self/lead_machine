import Link from "next/link";
import { requireSession, ensureDefaults } from "@/lib/session";
import { getT } from "@/lib/i18n";
import { setLanguage, signOut } from "./actions";
import {
  LayoutDashboard, Archive, Users, Building2, Search, Upload, Globe, Brain, ClipboardCheck, Target, Send,
  MessageSquare, BarChart3, Workflow, Ban, Plug, History, Package, Copy,
} from "lucide-react";

const NAV = [
  ["/", "overview", LayoutDashboard], ["/campaigns", "campaigns", Archive], ["/leads", "leads", Users], ["/companies", "companies", Building2],
  ["/discovery", "discovery", Search], ["/lookalike", "lookalike", Copy], ["/import", "import", Upload], ["/research", "research", Globe],
  ["/intelligence", "intelligence", Brain], ["/review", "review", ClipboardCheck], ["/icp", "icp", Target], ["/builder", "builder", Send],
  ["/replies", "replies", MessageSquare], ["/analytics", "analytics", BarChart3], ["/automations", "automations", Workflow],
  ["/exclusions", "exclusions", Ban], ["/products", "products", Package], ["/integrations", "integrations", Plug], ["/jobs", "jobs", History],
] as const;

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
          {NAV.map(([href, key, Icon]) => (
            <Link key={href} href={href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Icon size={15} /> {t(key)}
            </Link>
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
          {NAV.map(([href, key]) => <Link key={href} href={href} className="whitespace-nowrap text-xs text-muted-foreground">{t(key)}</Link>)}
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
