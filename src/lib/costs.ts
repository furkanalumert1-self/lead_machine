import type { SupabaseClient } from "@supabase/supabase-js";

/** Reference: previous manual run = 250 homepages for ~$0.17 on Apify (≈ $0.0007/page). Not a guarantee. */
export const COST_ESTIMATES = {
  apifyPerPageCheerio: 0.0008,
  apifyPerPageBrowser: 0.004,
  apolloCreditUsd: 0.025, // depends on plan; editable via workspace settings
  prospeoCreditUsd: 0.02,
  verificationPerEmail: 0.004,
  llmPerCall: 0.002,
};

export async function recordUsage(sb: SupabaseClient, ws: string, u: {
  provider: string; operation: string; costUsd: number; isEstimate?: boolean; units?: number; credits?: number;
  researchJobId?: string | null; jobId?: string | null; metadata?: Record<string, unknown>;
}) {
  await sb.from("api_usage").insert({
    workspace_id: ws, provider: u.provider, operation: u.operation, cost_usd: u.costUsd, cost_is_estimate: u.isEstimate ?? false,
    units: u.units ?? null, credits: u.credits ?? null, research_job_id: u.researchJobId ?? null, job_id: u.jobId ?? null, metadata: u.metadata ?? {},
  });
  if (u.researchJobId) {
    const { data } = await sb.from("research_jobs").select("actual_cost_usd, credits_consumed").eq("id", u.researchJobId).single();
    if (data) {
      const cc = (data.credits_consumed ?? {}) as Record<string, number>;
      if (u.credits) cc[u.provider] = (cc[u.provider] ?? 0) + u.credits;
      await sb.from("research_jobs").update({ actual_cost_usd: Number(data.actual_cost_usd ?? 0) + u.costUsd, credits_consumed: cc }).eq("id", u.researchJobId);
    }
  }
}

export async function spentSince(sb: SupabaseClient, ws: string, since: Date, provider?: string) {
  let q = sb.from("api_usage").select("cost_usd").eq("workspace_id", ws).gte("created_at", since.toISOString());
  if (provider) q = q.eq("provider", provider);
  const { data } = await q;
  return (data ?? []).reduce((a, r) => a + Number(r.cost_usd), 0);
}

/** Returns null if OK, otherwise a human-readable reason the budget would be exceeded. */
export async function checkBudget(sb: SupabaseClient, ws: string, plannedUsd: number, provider = "all"): Promise<string | null> {
  const { data: budgets } = await sb.from("budgets").select("*").eq("workspace_id", ws).in("provider", ["all", provider]);
  if (!budgets?.length) return null;
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (const b of budgets) {
    const prov = b.provider === "all" ? undefined : b.provider;
    if (b.daily_limit_usd != null) {
      const spent = await spentSince(sb, ws, dayStart, prov);
      if (spent + plannedUsd > Number(b.daily_limit_usd)) return `Daily budget (${b.provider}) $${b.daily_limit_usd} would be exceeded: spent $${spent.toFixed(3)} + planned $${plannedUsd.toFixed(3)}`;
    }
    if (b.monthly_limit_usd != null) {
      const spent = await spentSince(sb, ws, monthStart, prov);
      if (spent + plannedUsd > Number(b.monthly_limit_usd)) return `Monthly budget (${b.provider}) $${b.monthly_limit_usd} would be exceeded: spent $${spent.toFixed(3)} + planned $${plannedUsd.toFixed(3)}`;
    }
  }
  return null;
}

export function estimateDiscoveryCost(p: { companies: number; contactsPerCompany: number; websiteResearch: boolean; provider: "apollo" | "prospeo"; verify: boolean }) {
  const lines = [
    { item: `${p.provider} company search`, qty: Math.ceil(p.companies / 25), unitUsd: 0, note: "Search calls: plan dependent (often no credit)" },
    { item: `${p.provider} contact enrichment`, qty: p.companies * p.contactsPerCompany, unitUsd: p.provider === "apollo" ? COST_ESTIMATES.apolloCreditUsd : COST_ESTIMATES.prospeoCreditUsd },
    ...(p.websiteResearch
      ? [
          { item: "Apify homepage crawl", qty: p.companies, unitUsd: COST_ESTIMATES.apifyPerPageCheerio },
          { item: "Apify second pass (est. 30% × 3 pages)", qty: Math.ceil(p.companies * 0.3 * 3), unitUsd: COST_ESTIMATES.apifyPerPageCheerio },
        ]
      : []),
    ...(p.verify ? [{ item: "Email verification", qty: p.companies * p.contactsPerCompany, unitUsd: COST_ESTIMATES.verificationPerEmail }] : []),
    { item: "LLM (ambiguous cases only, est. 20%)", qty: Math.ceil(p.companies * 0.2), unitUsd: COST_ESTIMATES.llmPerCall },
  ];
  const total = lines.reduce((a, l) => a + l.qty * l.unitUsd, 0);
  return { lines, totalUsd: Math.round(total * 100) / 100, credits: p.companies * p.contactsPerCompany };
}
