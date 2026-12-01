/** Transparent company similarity used for lookalike ranking (pure, unit tested). */
export type CompanyFeatures = {
  id?: string; name?: string | null; domain?: string | null; industry: string | null; category: string | null; country: string | null;
  employee_count: number | null; business_model: string | null; technologies: string[]; keywords: string[];
};

const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a.map((x) => x.toLowerCase())), B = new Set(b.map((x) => x.toLowerCase()));
  if (!A.size && !B.size) return null;
  const inter = [...A].filter((x) => B.has(x)).length;
  return inter / (A.size + B.size - inter || 1);
};

export function similarity(ref: CompanyFeatures, cand: CompanyFeatures) {
  const parts: Array<{ name: string; weight: number; value: number | null; note: string }> = [];
  const eq = (a: string | null, b: string | null) => (a && b ? (a.toLowerCase() === b.toLowerCase() ? 1 : 0) : null);
  parts.push({ name: "industry", weight: 0.3, value: eq(ref.category ?? ref.industry, cand.category ?? cand.industry), note: `${ref.category ?? ref.industry ?? "?"} vs ${cand.category ?? cand.industry ?? "?"}` });
  const size = ref.employee_count && cand.employee_count ? 1 - Math.min(1, Math.abs(Math.log10(ref.employee_count) - Math.log10(cand.employee_count))) : null;
  parts.push({ name: "size", weight: 0.2, value: size, note: `${ref.employee_count ?? "?"} vs ${cand.employee_count ?? "?"} employees` });
  parts.push({ name: "country", weight: 0.1, value: eq(ref.country, cand.country), note: `${ref.country ?? "?"} vs ${cand.country ?? "?"}` });
  parts.push({ name: "business_model", weight: 0.1, value: eq(ref.business_model, cand.business_model), note: `${ref.business_model ?? "?"} vs ${cand.business_model ?? "?"}` });
  parts.push({ name: "technologies", weight: 0.15, value: jaccard(ref.technologies, cand.technologies), note: "tech overlap" });
  parts.push({ name: "keywords", weight: 0.15, value: jaccard(ref.keywords, cand.keywords), note: "keyword/content overlap" });
  const known = parts.filter((p) => p.value != null);
  // unknown attributes get a small neutral credit (0.3) so thin data cannot look like a perfect match
  const score = parts.reduce((a, p) => a + p.weight * (p.value == null ? 0.3 : p.value), 0);
  return {
    score: Math.round(score * 100) / 100,
    similar: known.filter((p) => (p.value as number) >= 0.6).map((p) => `${p.name}: ${p.note}`),
    differences: known.filter((p) => (p.value as number) < 0.6).map((p) => `${p.name}: ${p.note}`),
    unknown: parts.filter((p) => p.value == null).map((p) => p.name),
  };
}

export function bestMatch(refs: CompanyFeatures[], cand: CompanyFeatures) {
  let best = { ref: refs[0], sim: similarity(refs[0], cand) };
  for (const r of refs.slice(1)) {
    const s = similarity(r, cand);
    if (s.score > best.sim.score) best = { ref: r, sim: s };
  }
  return best;
}

/** Gate for scaling up: ≥70% of reviewed sample must be marked fit. */
export function sampleApprovalRate(results: Array<{ verdict?: "fit" | "not_fit" | null }>) {
  const reviewed = results.filter((r) => r.verdict);
  if (!reviewed.length) return { rate: null as number | null, reviewed: 0, canScale: false };
  const rate = reviewed.filter((r) => r.verdict === "fit").length / reviewed.length;
  return { rate, reviewed: reviewed.length, canScale: rate >= 0.7 && reviewed.length >= Math.min(20, results.length) };
}
