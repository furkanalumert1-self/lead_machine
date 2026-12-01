/**
 * Audience recommendations & saved searches persistence (shared by server actions and background jobs).
 * Recommendations are suggestions + Apollo URLs only — never fake lead records.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildApolloUrl, canonicalize, audienceFingerprint, assertValidApolloUrl, diffFilters } from "./url";
import type { ApolloFilters, ApolloFiltersInput, FilterExplanation } from "./schema";
import { PRODUCT_PRESETS, presetFilters } from "./presets";

export async function existingFingerprints(sb: SupabaseClient, ws: string, productId: string | null): Promise<Set<string>> {
  const out = new Set<string>();
  const { data: recs } = await sb.from("audience_recommendations").select("fingerprint").eq("workspace_id", ws);
  (recs ?? []).forEach((r) => out.add(r.fingerprint));
  let q = sb.from("apollo_search_versions").select("filters, apollo_searches!inner(product_id)").eq("workspace_id", ws).limit(5000);
  if (productId) q = q.eq("apollo_searches.product_id", productId);
  const { data: vers } = await q;
  (vers ?? []).forEach((v) => out.add(audienceFingerprint(v.filters as ApolloFilters, productId)));
  return out;
}

/** Inserts a recommendation unless the same audience was already suggested or saved. Returns id or null. */
export async function createRecommendation(sb: SupabaseClient, ws: string, r: {
  productId: string | null; source: string; title: string; rationale: string; evidence?: Record<string, unknown>;
  filters: ApolloFiltersInput; sourceCampaignIds?: string[]; known?: Set<string>;
}): Promise<string | null> {
  const filters = canonicalize(r.filters);
  const fp = createHash("sha256").update(audienceFingerprint(filters, r.productId)).digest("hex");
  const known = r.known ?? await existingFingerprints(sb, ws, r.productId);
  if (known.has(fp) || known.has(audienceFingerprint(filters, r.productId))) return null;
  const url = buildApolloUrl(filters);
  assertValidApolloUrl(url);
  const { data, error } = await sb.from("audience_recommendations").insert({
    workspace_id: ws, product_id: r.productId, source: r.source, title: r.title, rationale: r.rationale, evidence: r.evidence ?? {},
    filters, apollo_url: url, fingerprint: fp, source_campaign_ids: r.sourceCampaignIds ?? [],
  }).select("id").single();
  if (error) { if (error.code === "23505") return null; throw error; }
  known.add(fp);
  return data.id;
}

/** Creates a saved search (v1) or a new version of an existing one. Previous versions are never deleted. */
export async function saveSearchVersion(sb: SupabaseClient, ws: string, p: {
  searchId?: string | null; name?: string; productId?: string | null; icpVersionId?: string | null; origin?: string;
  sourceCampaignIds?: string[]; referenceCompanyIds?: string[]; targetLeadCount?: number | null;
  filters: ApolloFiltersInput; explanation?: FilterExplanation; changeSummary?: string | null; parentVersionId?: string | null; userId?: string | null;
}) {
  const filters = canonicalize(p.filters);
  const url = buildApolloUrl(filters);
  assertValidApolloUrl(url);
  let searchId = p.searchId ?? null;
  if (!searchId) {
    const { data, error } = await sb.from("apollo_searches").insert({
      workspace_id: ws, name: p.name ?? "Apollo search", product_id: p.productId ?? null, icp_version_id: p.icpVersionId ?? null, origin: p.origin ?? "manual",
      source_campaign_ids: p.sourceCampaignIds ?? [], reference_company_ids: p.referenceCompanyIds ?? [], target_lead_count: p.targetLeadCount ?? null,
      created_by: p.userId ?? null, workflow_status: "awaiting_leadmash_export",
    }).select("id").single();
    if (error) throw error;
    searchId = data.id;
  }
  const { data: last } = await sb.from("apollo_search_versions").select("id, version, filters").eq("search_id", searchId).order("version", { ascending: false }).limit(1).maybeSingle();
  const change = p.changeSummary ?? (last ? diffFilters(canonicalize(last.filters as ApolloFilters), filters).join("; ") || "no filter change" : "initial version");
  const { data: v, error: e2 } = await sb.from("apollo_search_versions").insert({
    workspace_id: ws, search_id: searchId, version: (last?.version ?? 0) + 1, search_type: filters.searchType, filters, apollo_url: url,
    url_hash: createHash("sha256").update(url).digest("hex"), explanation: p.explanation ?? {}, change_summary: change,
    parent_version_id: p.parentVersionId ?? last?.id ?? null, created_by: p.userId ?? null,
  }).select("id, version").single();
  if (e2) throw e2;
  await sb.from("apollo_searches").update({ current_version_id: v.id, last_used_at: new Date().toISOString(), ...(p.name ? { name: p.name } : {}) }).eq("id", searchId);
  if (p.sourceCampaignIds?.length) {
    await sb.from("search_campaign_links").upsert(p.sourceCampaignIds.map((c) => ({ search_id: searchId, campaign_id: c, workspace_id: ws, relation: "source" })), { onConflict: "search_id,campaign_id,relation", ignoreDuplicates: true });
  }
  return { searchId: searchId!, versionId: v.id, version: v.version, url };
}

/** Unused preset sub-sector audiences for a product (for weekly / replenishment suggestions). */
export function presetAudiences(productSlug: string, countries: string[]) {
  const p = PRODUCT_PRESETS[productSlug];
  if (!p) return [];
  const out: Array<{ title: string; filters: ApolloFilters; explain: FilterExplanation; subSector: string; country: string }> = [];
  for (const country of countries) {
    for (const sub of p.subSectors) {
      const { filters, explain } = presetFilters(productSlug, country, { subSector: sub.name });
      out.push({ title: `${sub.name} · ${country}`, filters, explain, subSector: sub.name, country });
    }
  }
  return out;
}
