import { bestMatch, type CompanyFeatures } from "../../lookalike";
import { upsertCompanies } from "../../entities";
import { recordUsage, COST_ESTIMATES } from "../../costs";
import type { JobHandler } from "../types";
import { getProvider } from "./discovery";

/**
 * Builds a 50-company sample similar to 1–10 reference companies.
 * Uses the provider's native lookalike filter when available (Prospeo `company_lookalike`,
 * Apollo `lookalike_organization_ids`), otherwise attribute-based search; then ranks locally
 * with an explainable similarity score.
 */
export const runLookalike: JobHandler = async (ctx) => {
  const { searchId } = ctx.job.payload as { searchId: string };
  const { data: s } = await ctx.sb.from("lookalike_searches").select("*").eq("id", searchId).single();
  if (!s) return { done: true };
  await ctx.sb.from("lookalike_searches").update({ status: "running" }).eq("id", searchId);
  const { data: refs } = await ctx.sb.from("companies").select("id, legal_name, brand_name, domain, industry, category, country, employee_count, business_model, technologies, provider_ids, custom_fields").in("id", s.reference_company_ids);
  const refF: CompanyFeatures[] = (refs ?? []).map((r) => ({ id: r.id, name: r.brand_name ?? r.legal_name, domain: r.domain, industry: r.industry, category: r.category, country: r.country, employee_count: r.employee_count, business_model: r.business_model, technologies: r.technologies ?? [], keywords: [] }));
  const providerName = (s.provider === "prospeo" ? "prospeo" : "apollo") as "apollo" | "prospeo";
  const prov = getProvider(providerName);
  const providerIds = (refs ?? []).map((r) => (r.provider_ids as Record<string, string>)?.[providerName]).filter(Boolean);
  const countries = [...new Set(refF.map((r) => r.country).filter(Boolean))] as string[];
  const sizes = refF.map((r) => r.employee_count).filter(Boolean) as number[];
  const exclude = refF.map((r) => r.domain).filter(Boolean) as string[];
  const icpText = providerIds.length ? undefined : `Companies similar to: ${refF.map((r) => `${r.name} (${r.domain}, ${r.category ?? r.industry ?? ""})`).join("; ")}`;

  const candidates: CompanyFeatures[] = [];
  const credit = providerName === "apollo" ? COST_ESTIMATES.apolloCreditUsd : COST_ESTIMATES.prospeoCreditUsd;
  for (let page = 1; candidates.length < s.sample_size * 2 && page <= 4; page++) {
    const r = await prov.searchCompanies({
      countries: countries.length ? countries : undefined, employeeMin: sizes.length ? Math.floor(Math.min(...sizes) / 2) : null, employeeMax: sizes.length ? Math.ceil(Math.max(...sizes) * 2) : null,
      excludeDomains: exclude, lookalikeOf: { providerIds, icpText }, industries: providerIds.length || providerName === "prospeo" ? undefined : [...new Set(refF.map((x) => x.industry).filter(Boolean))] as string[],
    }, page);
    await recordUsage(ctx.sb, ctx.ws, { provider: providerName, operation: "lookalike_search", costUsd: r.creditsUsed * credit, isEstimate: true, credits: r.creditsUsed });
    for (const c of r.companies) if (c.domain && !exclude.includes(c.domain)) candidates.push({ name: c.name, domain: c.domain, industry: c.industry, category: null, country: c.country, employee_count: c.employeeCount, business_model: null, technologies: [], keywords: c.keywords });
    if (!r.companies.length) break;
  }
  const ranked = candidates.map((c) => ({ c, m: bestMatch(refF, c) })).sort((a, b) => b.m.sim.score - a.m.sim.score).slice(0, s.sample_size);
  const ids = await upsertCompanies(ctx.sb, ctx.ws, ranked.map(({ c }) => ({ domain: c.domain!, legal_name: c.name, industry: c.industry, country: c.country, employee_count: c.employee_count })), { source: `${providerName}:lookalike`, confidence: 0.6 });
  const results = ranked.map(({ c, m }) => ({
    company_id: ids.get(c.domain!) ?? null, name: c.name, domain: c.domain, similarity: m.sim.score, matched_reference: m.ref.name, matched_reference_id: m.ref.id,
    similar: m.sim.similar, differences: m.sim.differences, unknown: m.sim.unknown,
    reason: `${providerIds.length ? "Provider lookalike match" : "Attribute search"}; closest to ${m.ref.name} (${Math.round(m.sim.score * 100)}%)`, verdict: null,
  }));
  await ctx.sb.from("lookalike_searches").update({ status: "sample_ready", results }).eq("id", searchId);
  return { done: true, result: { sample: results.length } };
};
