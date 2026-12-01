import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { ApolloBuilder, type BuilderProps } from "./builder";
import { canonicalize } from "@/lib/apollo/url";
import { presetFilters } from "@/lib/apollo/presets";
import type { ApolloFilters, FilterExplanation } from "@/lib/apollo/schema";

export const dynamic = "force-dynamic";

type SP = { search?: string; rec?: string; campaigns?: string; mode?: string; product?: string; ref?: string | string[] };

export default async function ApolloPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const [{ data: products }, { data: camps }, { data: opps }, { data: recentCos }] = await Promise.all([
    sb.from("products").select("id, name, slug, description").eq("workspace_id", workspaceId).eq("is_active", true).order("created_at"),
    sb.from("campaigns").select("id, name, status, campaign_metrics(contacted_count, positive_reply_count)").eq("workspace_id", workspaceId).order("created_remote_at", { ascending: false, nullsFirst: false }).limit(300),
    sb.from("sales_opportunities").select("stage, companies(id, legal_name, brand_name, domain)").eq("workspace_id", workspaceId).in("stage", ["interested", "meeting_booked", "demo_completed", "proposal_sent", "closed_won"]).limit(300),
    sb.from("companies").select("id, legal_name, brand_name, domain, category").eq("workspace_id", workspaceId).eq("research_status", "completed").order("updated_at", { ascending: false }).limit(100),
  ]);
  const companies = new Map<string, { id: string; label: string; hint?: string }>();
  for (const o of opps ?? []) { const c = o.companies as unknown as { id: string; legal_name: string; brand_name: string; domain: string } | null; if (c) companies.set(c.id, { id: c.id, label: c.brand_name ?? c.legal_name ?? c.domain, hint: o.stage }); }
  for (const c of recentCos ?? []) if (!companies.has(c.id)) companies.set(c.id, { id: c.id, label: c.brand_name ?? c.legal_name ?? c.domain, hint: c.category ?? "" });

  let initial: BuilderProps["initial"] = {
    searchId: null, versionId: null, name: "", productId: sp.product ?? products?.[0]?.id ?? null, filters: canonicalize({ searchType: "people" }), explain: {},
    mode: (["ai", "manual", "campaign", "reference"].includes(sp.mode ?? "") ? sp.mode : "ai") as BuilderProps["initial"]["mode"],
    campaignIds: sp.campaigns ? sp.campaigns.split(",") : [], referenceIds: Array.isArray(sp.ref) ? sp.ref : sp.ref ? [sp.ref] : [], targetLeadCount: null, description: "", origin: "manual",
  };
  if (sp.search) {
    const { data: s } = await sb.from("apollo_searches").select("id, name, product_id, origin, source_campaign_ids, reference_company_ids, target_lead_count, current_version_id").eq("id", sp.search).eq("workspace_id", workspaceId).single();
    const { data: v } = s?.current_version_id ? await sb.from("apollo_search_versions").select("id, filters, explanation").eq("id", s.current_version_id).single() : { data: null };
    if (s && v) initial = { ...initial, searchId: s.id, versionId: v.id, name: s.name, productId: s.product_id, filters: canonicalize(v.filters as ApolloFilters), explain: v.explanation as FilterExplanation, mode: "manual", campaignIds: s.source_campaign_ids, referenceIds: s.reference_company_ids, targetLeadCount: s.target_lead_count, origin: s.origin };
  } else if (sp.rec) {
    const { data: r } = await sb.from("audience_recommendations").select("title, product_id, filters, rationale, source_campaign_ids").eq("id", sp.rec).eq("workspace_id", workspaceId).single();
    if (r) initial = { ...initial, name: r.title, productId: r.product_id, filters: canonicalize(r.filters as ApolloFilters), explain: { country: r.rationale ?? undefined }, mode: "manual", campaignIds: r.source_campaign_ids, origin: "recommendation" };
  } else if (initial.mode === "manual" && initial.productId) {
    const p = products?.find((x) => x.id === initial.productId);
    if (p) { const r = presetFilters(p.slug, "Turkey"); initial = { ...initial, filters: r.filters, explain: r.explain }; }
  }

  return (
    <div>
      <PageHeader title="Apollo URL Builder" description="Apollo API anahtarı gerekmez. AI yalnızca yapılandırılmış filtre önerir; URL deterministik olarak üretilir ve docs/apollo-url-rules.md kurallarına göre doğrulanır." />
      <ApolloBuilder products={products ?? []} companies={[...companies.values()]} initial={initial}
        campaigns={(camps ?? []).map((c) => { const m = (Array.isArray(c.campaign_metrics) ? c.campaign_metrics[0] : c.campaign_metrics) as { contacted_count: number | null; positive_reply_count: number | null } | null; return { id: c.id, label: c.name, hint: `${c.status} · contacted ${m?.contacted_count ?? "unavailable"} · olumlu ${m?.positive_reply_count ?? "unavailable"}` }; })} />
    </div>
  );
}
