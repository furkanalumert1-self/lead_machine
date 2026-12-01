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

export async function ensureDefaults() {
  const { sb, workspaceId } = await requireSession();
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
