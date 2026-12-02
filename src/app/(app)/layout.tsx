import { requireSession, ensureDefaults } from "@/lib/session";
import { getT, getProductFilter, getTheme } from "@/lib/i18n";
import { dict } from "@/lib/i18n/dict";
import { AppShell } from "@/components/app/shell";
import { setLanguage, signOut, setProduct } from "./actions";

/**
 * Shared shell. With the App Router this layout is NOT re-rendered on client navigations between pages,
 * so the sidebar/topbar keep their state and only the page segment streams in (with loading.tsx skeletons).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { sb, email, workspaceId } = await requireSession();
  await ensureDefaults(); // no-op unless the performance migration is missing
  const [{ locale }, product, theme, { data: products }, { count: unread }] = await Promise.all([
    getT(), getProductFilter(), getTheme(),
    sb.from("products").select("id, name").eq("workspace_id", workspaceId).eq("is_active", true).order("created_at"),
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).is("read_at", null),
  ]);
  return (
    <AppShell labels={dict[locale]} email={email} products={products ?? []} product={product} locale={locale} theme={theme} unread={unread ?? 0}
      actions={{ setLanguage, signOut, setProduct }}>
      {children}
    </AppShell>
  );
}
