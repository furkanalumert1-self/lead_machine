/**
 * Lead Discovery: companies first, then people (≥2 per company where possible), then enrichment,
 * then the shared research/scoring/QC pipeline. Never fabricates contacts.
 */
import { env } from "../../env";
import { ApolloProvider, ProspeoProvider, classifyPersona, type DiscoveryProvider, type FoundCompany, type FoundPerson } from "../../integrations/providers";
import { upsertCompanies, upsertContacts } from "../../entities";
import { checkBudget, recordUsage, COST_ESTIMATES } from "../../costs";
import { evaluateSuppression, loadSuppressionsFor } from "../../suppression";
import { enqueue, notify } from "../queue";
import type { JobHandler } from "../types";
import { NonRetryable } from "./instantly";

export type DiscoveryParams = {
  productId: string;
  provider: "apollo" | "prospeo";
  countries?: string[]; industries?: string[]; keywords?: string[];
  employeeMin?: number | null; employeeMax?: number | null;
  companyTarget: number; contactsPerCompany: number;
  titles?: string[]; seniorities?: string[];
  minScore?: number; excludeContacted?: boolean; websiteResearch?: boolean;
  lookalike?: { providerIds?: string[]; icpText?: string };
  maxCostUsd?: number;
};

export function getProvider(name: "apollo" | "prospeo"): DiscoveryProvider {
  if (name === "apollo") { if (!env.apolloApiKey) throw new NonRetryable("Apollo not connected (APOLLO_API_KEY missing)"); return new ApolloProvider(env.apolloApiKey); }
  if (!env.prospeoApiKey) throw new NonRetryable("Prospeo not connected (PROSPEO_API_KEY missing)");
  return new ProspeoProvider(env.prospeoApiKey);
}

export const runDiscovery: JobHandler = async (ctx) => {
  const st = ctx.job.payload as { researchJobId: string; params: DiscoveryParams; page?: number; companyIds?: string[]; stage?: "companies" | "people" };
  const p = st.params;
  const prov = getProvider(p.provider);
  const companyIds = new Set(st.companyIds ?? []);
  let page = st.page ?? 1;
  const creditUsd = p.provider === "apollo" ? COST_ESTIMATES.apolloCreditUsd : COST_ESTIMATES.prospeoCreditUsd;

  if ((st.stage ?? "companies") === "companies") {
    // known domains to exclude (already in DB = already contacted or researched)
    const { data: known } = p.excludeContacted !== false
      ? await ctx.sb.from("campaign_leads").select("companies(domain)").eq("workspace_id", ctx.ws).not("company_id", "is", null).limit(5000)
      : { data: [] };
    const excludeDomains = [...new Set(((known ?? []) as unknown as Array<{ companies: { domain: string } | null }>).map((k) => k.companies?.domain).filter(Boolean) as string[])];
    while (companyIds.size < p.companyTarget) {
      const over = await checkBudget(ctx.sb, ctx.ws, creditUsd, p.provider);
      if (over || (p.maxCostUsd != null && (await jobCost(ctx, st.researchJobId)) >= p.maxCostUsd)) {
        await stopForBudget(ctx, st.researchJobId, over ?? `Job max cost $${p.maxCostUsd} reached`);
        return { done: true };
      }
      const res = await prov.searchCompanies({ countries: p.countries, industries: p.industries, keywords: p.keywords, employeeMin: p.employeeMin, employeeMax: p.employeeMax, excludeDomains, lookalikeOf: p.lookalike }, page);
      await recordUsage(ctx.sb, ctx.ws, { provider: p.provider, operation: "search_companies", costUsd: res.creditsUsed * creditUsd, isEstimate: true, credits: res.creditsUsed, researchJobId: st.researchJobId, jobId: ctx.job.id });
      const fresh = res.companies.filter((c) => c.domain && !excludeDomains.includes(c.domain));
      const supp = await loadSuppressionsFor(ctx.sb, ctx.ws, fresh.map((c) => c.domain!));
      const allowed = fresh.filter((c) => !evaluateSuppression({ email: null, domain: c.domain, companyId: null }, supp, p.productId).length);
      const take = allowed.slice(0, p.companyTarget - companyIds.size);
      const ids = await upsertCompanies(ctx.sb, ctx.ws, take.map((c) => mapCompany(c, p.provider)), { source: p.provider, confidence: 0.7 });
      ids.forEach((id) => companyIds.add(id));
      await ctx.sb.from("source_records").insert(take.map((c) => ({ workspace_id: ctx.ws, provider: p.provider, provider_record_id: c.providerId, entity_type: "company", company_id: ids.get(c.domain!) ?? null, raw: c.raw as Record<string, unknown> })));
      page++;
      if (!res.companies.length || (res.totalPages != null && page > res.totalPages)) break;
      if (Date.now() > ctx.deadline) return { continue: true, payload: { ...st, page, companyIds: [...companyIds], stage: "companies" } };
    }
    await ctx.sb.from("research_jobs").update({ companies_researched: companyIds.size }).eq("id", st.researchJobId);
    return { continue: true, delayMs: 0, payload: { ...st, companyIds: [...companyIds], stage: "people", page: 0 } };
  }

  // ---- people stage: batches of 25 companies ----
  const all = [...companyIds];
  let idx = st.page ?? 0;
  let enriched = 0;
  while (idx < all.length) {
    const batch = all.slice(idx, idx + 25);
    const { data: cos } = await ctx.sb.from("companies").select("id, domain").in("id", batch);
    const domains = (cos ?? []).map((c) => c.domain).filter(Boolean) as string[];
    const found = await prov.searchPeople({ domains, titles: p.titles, seniorities: p.seniorities, perCompany: p.contactsPerCompany });
    await recordUsage(ctx.sb, ctx.ws, { provider: p.provider, operation: "search_people", costUsd: found.creditsUsed * creditUsd, isEstimate: true, credits: found.creditsUsed, researchJobId: st.researchJobId });
    // choose best N per company: mix decision maker + champion
    const byDomain = new Map<string, FoundPerson[]>();
    for (const person of found.people) if (person.companyDomain) byDomain.set(person.companyDomain, [...(byDomain.get(person.companyDomain) ?? []), person]);
    const picked: FoundPerson[] = [];
    for (const [, list] of byDomain) {
      const ranked = list.map((x) => ({ x, role: classifyPersona(x.title, x.seniority) }))
        .sort((a, b) => rank(a.role) - rank(b.role));
      const roles = new Set<string>();
      for (const r of ranked) { if (picked.filter((q) => q.companyDomain === r.x.companyDomain).length >= p.contactsPerCompany) break; if (!roles.has(r.role) || ranked.length <= p.contactsPerCompany) { picked.push(r.x); roles.add(r.role); } }
      for (const r of ranked) { if (picked.filter((q) => q.companyDomain === r.x.companyDomain).length >= p.contactsPerCompany) break; if (!picked.includes(r.x)) picked.push(r.x); }
    }
    const people: FoundPerson[] = [];
    for (const person of picked) {
      const over = await checkBudget(ctx.sb, ctx.ws, creditUsd, p.provider);
      if (over) { await stopForBudget(ctx, st.researchJobId, over); return { done: true }; }
      const r = await prov.enrichPerson(person);
      await recordUsage(ctx.sb, ctx.ws, { provider: p.provider, operation: "enrich_person", costUsd: r.creditsUsed * creditUsd, isEstimate: true, credits: r.creditsUsed, researchJobId: st.researchJobId });
      if (r.person?.email) people.push(r.person); // no email = no fake lead
    }
    const coMap = new Map((cos ?? []).map((c) => [c.domain, c.id]));
    const ids = await upsertContacts(ctx.sb, ctx.ws, people.map((x) => ({
      first_name: x.firstName, last_name: x.lastName, full_name: x.fullName ?? [x.firstName, x.lastName].filter(Boolean).join(" "), job_title: x.title, seniority: x.seniority,
      department: x.departments[0] ?? null, linkedin_url: x.linkedinUrl, primary_email: x.email, company_id: x.companyDomain ? coMap.get(x.companyDomain) ?? null : null,
      persona_role: classifyPersona(x.title, x.seniority), lead_source: p.provider, assigned_product_id: p.productId, provider_ids: { [p.provider]: x.providerId },
    })), { source: p.provider, confidence: 0.75 });
    for (const x of people) {
      const cid = ids.get(x.email!.toLowerCase());
      if (cid) await ctx.sb.from("contact_emails").upsert({ workspace_id: ctx.ws, contact_id: cid, email: x.email!.toLowerCase(), is_primary: true, verification_status: x.emailStatus ?? "unverified", verification_provider: p.provider, verified_at: x.emailStatus ? new Date().toISOString() : null, source: p.provider }, { onConflict: "workspace_id,email" });
    }
    enriched += people.length;
    idx += batch.length;
    if (p.websiteResearch !== false) {
      await enqueue(ctx.sb, ctx.ws, "research.websites", { companyIds: batch, productId: p.productId, researchJobId: st.researchJobId, minScore: p.minScore }, { researchJobId: st.researchJobId, priority: 100 });
    }
    if (Date.now() > ctx.deadline && idx < all.length) {
      await bump(ctx, st.researchJobId, enriched);
      return { continue: true, payload: { ...st, page: idx } };
    }
  }
  await bump(ctx, st.researchJobId, enriched);
  await ctx.sb.from("research_jobs").update({ status: "completed", finished_at: new Date().toISOString() }).eq("id", st.researchJobId);
  return { done: true, result: { companies: all.length, enriched } };
};

const rank = (r: string) => (r === "decision_maker" ? 0 : r === "internal_champion" ? 1 : r === "end_user" ? 2 : 3);

function mapCompany(c: FoundCompany, provider: string) {
  return { domain: c.domain, legal_name: c.name, website: c.website, industry: c.industry, country: c.country, city: c.city, employee_count: c.employeeCount, linkedin_url: c.linkedinUrl, provider_ids: { [provider]: c.providerId } };
}

async function jobCost(ctx: Parameters<JobHandler>[0], id: string) {
  const { data } = await ctx.sb.from("research_jobs").select("actual_cost_usd").eq("id", id).single();
  return Number(data?.actual_cost_usd ?? 0);
}
async function bump(ctx: Parameters<JobHandler>[0], id: string, n: number) {
  const { data } = await ctx.sb.from("research_jobs").select("contacts_enriched").eq("id", id).single();
  await ctx.sb.from("research_jobs").update({ contacts_enriched: (data?.contacts_enriched ?? 0) + n }).eq("id", id);
}
async function stopForBudget(ctx: Parameters<JobHandler>[0], id: string, reason: string) {
  await ctx.sb.from("research_jobs").update({ status: "budget_stopped", error: reason, finished_at: new Date().toISOString() }).eq("id", id);
  await ctx.sb.from("automation_rules").update({ last_status: `paused: ${reason}` }).eq("workspace_id", ctx.ws).eq("enabled", true);
  await notify(ctx.sb, ctx.ws, "warn", "Discovery stopped: budget/credit limit", reason);
}
