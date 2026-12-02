import { redirect } from "next/navigation";
import { getServerClient, getSessionContext } from "./supabase/server";

export const DEFAULT_PRODUCTS = [
  { slug: "callypso-engage", name: "Callypso Engage", research_profile: "ecommerce", description: "E-ticaret otomasyonları", personalization_variables: ["marka", "altyapi", "gozlem_1", "gozlem_2"] },
  { slug: "omniexport", name: "OmniExport", research_profile: "export", description: "İhracat müşteri kazanımı ve teklif takip otomasyonları", personalization_variables: ["marka", "gozlem_1", "gozlem_2"] },
  { slug: "geoadra", name: "GeoAdra", research_profile: "geo", description: "Yapay zekâ aramalarında marka görünürlüğü", personalization_variables: ["marka"] },
];

/** For server components/actions: returns RLS-bound client + workspace, or redirects to /login. */
export async function requireSession() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  const sb = await getServerClient();
  return { sb, ...ctx };
}

/** Legacy path, only used when migration 20261203000001 (ensure_workspace_defaults RPC) is not applied yet. */
export async function ensureDefaults() {
  const { headers } = await import("next/headers");
  if ((await headers()).get("x-cli-bootstrap") !== "legacy") return;
  const { sb, workspaceId } = await requireSession();
  // lead pool monitor (default threshold 200) — one rule per product, created once
  const { data: prods } = await sb.from("products").select("id").eq("workspace_id", workspaceId);
  const { data: rules } = await sb.from("automation_rules").select("product_id").eq("workspace_id", workspaceId).eq("kind", "replenish_pool");
  const missing = (prods ?? []).filter((p) => !(rules ?? []).some((r) => r.product_id === p.id));
  if (missing.length) await sb.from("automation_rules").insert(missing.map((p) => ({ workspace_id: workspaceId, product_id: p.id, name: "Lead havuzu kontrolü", kind: "replenish_pool", enabled: true, config: { pool_min: 200 } })));
  const { count } = await sb.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  if (!count) {
    await sb.from("products").insert(DEFAULT_PRODUCTS.map((p) => ({ ...p, workspace_id: workspaceId })));
    await sb.from("exclusion_lists").insert([
      { workspace_id: workspaceId, name: "Unsubscribes (mandatory)", reason: "unsubscribe", is_mandatory: true },
      { workspace_id: workspaceId, name: "Hard bounces (mandatory)", reason: "hard_bounce", is_mandatory: true },
      { workspace_id: workspaceId, name: "Do not contact (mandatory)", reason: "do_not_contact", is_mandatory: true },
      { workspace_id: workspaceId, name: "Customers", reason: "customer", is_mandatory: false },
      { workspace_id: workspaceId, name: "Competitors", reason: "competitor", is_mandatory: false },
      { workspace_id: workspaceId, name: "Manual blacklist", reason: "blacklist", is_mandatory: false },
    ]);
  }
}
