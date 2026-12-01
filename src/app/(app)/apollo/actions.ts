"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { audit, enqueue } from "@/lib/jobs/queue";
import { aiGuidedSuggestion, campaignBasedFilters, referenceCompanyFilters, type RefCompany } from "@/lib/apollo/suggest";
import { saveSearchVersion, createRecommendation } from "@/lib/apollo/recommendations";
import { canonicalize, buildApolloUrl } from "@/lib/apollo/url";
import { adjustSearch } from "@/lib/apollo/presets";
import { ApolloFiltersSchema, type ApolloFilters, type FilterExplanation } from "@/lib/apollo/schema";
import { loadOutcomeRows } from "@/lib/outcomes";
import { recordUsage } from "@/lib/costs";

export type SuggestResult = { ok: true; filters: ApolloFilters; explain: FilterExplanation; warnings: string[]; needsCountry: boolean; method: string; insights?: unknown; note?: string } | { ok: false; error: string };

export async function suggestAiAction(input: { productId: string; description: string; country: string | null }): Promise<SuggestResult> {
  const { sb, workspaceId } = await requireSession();
  const { data: product } = await sb.from("products").select("slug, name").eq("id", input.productId).eq("workspace_id", workspaceId).single();
  if (!product) return { ok: false, error: "Ürün bulunamadı" };
  if (!input.description.trim()) return { ok: false, error: "Ürün / hedef müşteri açıklaması girin" };
  try {
    const r = await aiGuidedSuggestion(product.slug, product.name, input.description, input.country || null);
    if (r.costUsd) await recordUsage(sb, workspaceId, { provider: "llm", operation: "apollo_ai_suggest", costUsd: r.costUsd });
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 300) };
  }
}

export async function suggestFromCampaignsAction(input: { campaignIds: string[]; country: string | null }): Promise<SuggestResult> {
  const { sb, workspaceId } = await requireSession();
  if (!input.campaignIds.length) return { ok: false, error: "En az bir kampanya seçin" };
  const rows = await loadOutcomeRows(sb, workspaceId, { campaignIds: input.campaignIds });
  const r = campaignBasedFilters(rows, input.country || null);
  return { ok: true, filters: r.filters, explain: r.explain, warnings: r.warnings, needsCountry: r.needsCountry, method: "campaign_analysis", insights: { segments: r.insights, overallPositiveRate: r.overallPositiveRate, contacted: rows.filter((x) => x.contacted).length } };
}

export async function suggestFromReferencesAction(input: { companyIds: string[]; country: string | null }): Promise<SuggestResult> {
  const { sb, workspaceId } = await requireSession();
  const ids = input.companyIds.slice(0, 10);
  if (!ids.length) return { ok: false, error: "1–10 referans firma seçin" };
  const { data: cos } = await sb.from("companies").select("id, legal_name, brand_name, category, industry, country, employee_count, technologies").in("id", ids).eq("workspace_id", workspaceId);
  const { data: sigs } = await sb.from("company_signals").select("company_id, signal_type").in("company_id", ids).eq("is_current", true).eq("status", "detected");
  const refs: RefCompany[] = (cos ?? []).map((c) => ({ name: c.brand_name ?? c.legal_name, category: c.category, industry: c.industry, country: c.country, employee_count: c.employee_count, technologies: c.technologies ?? [], signals: (sigs ?? []).filter((s) => s.company_id === c.id).map((s) => s.signal_type) }));
  const r = referenceCompanyFilters(refs, input.country || null);
  return { ok: true, filters: r.filters, explain: r.explain, warnings: [r.note], needsCountry: r.needsCountry, method: "reference_companies", insights: { commonSignals: r.commonSignals }, note: r.note };
}

export async function saveSearchAction(input: {
  searchId?: string | null; name: string; productId: string | null; origin: string; filters: unknown; explanation: FilterExplanation;
  sourceCampaignIds?: string[]; referenceCompanyIds?: string[]; targetLeadCount?: number | null; changeSummary?: string | null; parentVersionId?: string | null;
}): Promise<{ ok: true; searchId: string; versionId: string; version: number; url: string } | { ok: false; error: string }> {
  const { sb, workspaceId, userId } = await requireSession();
  const parsed = ApolloFiltersSchema.safeParse(input.filters);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const { data: icp } = input.productId
    ? await sb.from("icp_profiles").select("active_version_id").eq("product_id", input.productId).not("active_version_id", "is", null).limit(1).maybeSingle()
    : { data: null };
  try {
    const r = await saveSearchVersion(sb, workspaceId, {
      searchId: input.searchId, name: input.name || "Apollo search", productId: input.productId, icpVersionId: icp?.active_version_id ?? null,
      origin: input.origin, sourceCampaignIds: input.sourceCampaignIds, referenceCompanyIds: input.referenceCompanyIds, targetLeadCount: input.targetLeadCount ?? null,
      filters: parsed.data, explanation: input.explanation, changeSummary: input.changeSummary, parentVersionId: input.parentVersionId, userId,
    });
    await audit(sb, workspaceId, "apollo.search_saved", { actorUserId: userId, actorKind: "user", entityId: r.searchId, details: { version: r.version } });
    revalidatePath("/searches");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 300) };
  }
}

/** User types the total Apollo shows (we never pretend to know it). */
export async function setResultCount(f: FormData) {
  const { sb } = await requireSession();
  const versionId = String(f.get("version_id"));
  const n = Number(f.get("count"));
  if (!Number.isFinite(n) || n < 0) return;
  await sb.from("apollo_search_versions").update({ user_result_count: Math.round(n) }).eq("id", versionId);
  revalidatePath(`/searches/${f.get("search_id")}`);
}

/** Saves an expand/narrow alternative as a new version (previous URLs are kept). */
export async function applyAdjustment(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const searchId = String(f.get("search_id")), versionId = String(f.get("version_id")), id = String(f.get("adjustment"));
  const { data: v } = await sb.from("apollo_search_versions").select("filters, user_result_count").eq("id", versionId).single();
  if (!v || v.user_result_count == null) return;
  const { data: s } = await sb.from("apollo_searches").select("target_lead_count").eq("id", searchId).single();
  const target = { min: Number(f.get("target_min") ?? 300), max: Number(f.get("target_max") ?? 2000) };
  const adj = adjustSearch(canonicalize(v.filters as ApolloFilters), v.user_result_count, target).suggestions.find((x) => x.id === id);
  if (!adj) return;
  void s;
  await saveSearchVersion(sb, workspaceId, { searchId, filters: adj.filters, changeSummary: `${adj.label} (${v.user_result_count} sonuçtan)`, parentVersionId: versionId, userId });
  revalidatePath(`/searches/${searchId}`);
}

export async function setCurrentVersion(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("apollo_searches").update({ current_version_id: String(f.get("version_id")), last_used_at: new Date().toISOString() }).eq("id", String(f.get("search_id")));
  revalidatePath(`/searches/${f.get("search_id")}`);
}

export async function duplicateSearch(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const { data: s } = await sb.from("apollo_searches").select("name, product_id, origin, source_campaign_ids, reference_company_ids, target_lead_count, current_version_id").eq("id", String(f.get("search_id"))).single();
  if (!s) return;
  const { data: v } = await sb.from("apollo_search_versions").select("filters, explanation").eq("id", s.current_version_id).single();
  const r = await saveSearchVersion(sb, workspaceId, { name: `${s.name} (kopya)`, productId: s.product_id, origin: s.origin, sourceCampaignIds: s.source_campaign_ids, referenceCompanyIds: s.reference_company_ids, targetLeadCount: s.target_lead_count, filters: v!.filters as ApolloFilters, explanation: v!.explanation as FilterExplanation, userId });
  redirect(`/searches/${r.searchId}`);
}

export async function archiveSearch(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("apollo_searches").update({ status: String(f.get("status")) === "active" ? "active" : "archived" }).eq("id", String(f.get("search_id")));
  revalidatePath("/searches");
}

// ---------------------------------------------------------------- recommendations
export async function acceptRecommendation(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const { data: rec } = await sb.from("audience_recommendations").select("*").eq("id", String(f.get("id"))).eq("workspace_id", workspaceId).single();
  if (!rec) return;
  const r = await saveSearchVersion(sb, workspaceId, { name: rec.title, productId: rec.product_id, origin: "recommendation", sourceCampaignIds: rec.source_campaign_ids, filters: rec.filters as ApolloFilters, explanation: { country: rec.rationale ?? undefined }, userId });
  await sb.from("audience_recommendations").update({ status: "accepted", apollo_search_id: r.searchId }).eq("id", rec.id);
  redirect(`/searches/${r.searchId}`);
}
export async function dismissRecommendation(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("audience_recommendations").update({ status: "dismissed" }).eq("id", String(f.get("id")));
  revalidatePath("/audiences");
}
export async function runWeeklyAudienceNow() {
  const { sb, workspaceId } = await requireSession();
  await enqueue(sb, workspaceId, "audience.weekly", { trigger: "manual" }, { dedupeKey: "audience_weekly_manual", priority: 20 });
  revalidatePath("/audiences");
}

/** Campaign Archive → "Generate New Audience": analyses the campaign and stores a recommendation (user approves by saving). */
export async function generateAudienceFromCampaign(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const campaignId = String(f.get("campaign_id"));
  const { data: camp } = await sb.from("campaigns").select("id, name, product_id, country").eq("id", campaignId).eq("workspace_id", workspaceId).single();
  if (!camp) return;
  const rows = await loadOutcomeRows(sb, workspaceId, { campaignIds: [campaignId] });
  const r = campaignBasedFilters(rows, camp.country);
  const id = await createRecommendation(sb, workspaceId, {
    productId: camp.product_id, source: "campaign_analysis", title: `${camp.name} → yeni hedef kitle`,
    rationale: [...r.warnings, r.explain.personTitles, r.explain.qOrganizationKeywordTags, r.explain.organizationNumEmployeesRanges].filter(Boolean).join(" · "),
    evidence: { insights: r.insights, overallPositiveRate: r.overallPositiveRate, contacted: rows.filter((x) => x.contacted).length }, filters: r.filters, sourceCampaignIds: [campaignId],
  });
  redirect(id ? `/audiences?highlight=${id}` : `/apollo?campaigns=${campaignId}&mode=campaign`);
}

export async function previewUrl(filters: unknown): Promise<string | null> {
  const p = ApolloFiltersSchema.safeParse(filters);
  return p.success ? buildApolloUrl(p.data) : null;
}
