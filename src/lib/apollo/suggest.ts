/**
 * Audience → Apollo filter suggestions.
 * 1) AI guided: LLM returns STRUCTURED filters (validated by Zod); a deterministic rule fallback works without an LLM.
 * 2) Campaign based: segment stats from synced Instantly outcomes (rate + denominator, small-sample aware).
 * 3) Reference companies: shared attributes of 1–10 companies (not Apollo's own lookalike search).
 */
import { z } from "zod";
import { complete, llmAvailable, parseJsonLoose } from "../llm";
import { ApolloFiltersSchema, SENIORITIES, EMPLOYEE_RANGE_VALUES, VERIFIED_TECH_UIDS, type ApolloFilters, type FilterExplanation } from "./schema";
import { applyMarketRules, apolloSuitability, PRODUCT_PRESETS, presetFilters, isTurkey } from "./presets";
import { canonicalize } from "./url";
import { breakdown, MIN_SAMPLE, type OutcomeRow } from "../analytics";
import { fold } from "../text";

export type Suggestion = { filters: ApolloFilters; explain: FilterExplanation; needsCountry: boolean; warnings: string[]; costUsd?: number; method: "llm" | "rules" };

const AiOutput = z.object({
  country: z.string().nullable().optional(),
  cities: z.array(z.string()).optional().default([]),
  target_customer: z.string().optional(),
  titles_en: z.array(z.string()).default([]),
  titles_local: z.array(z.string()).default([]),
  seniorities: z.array(z.string()).default([]),
  industry_keywords_en: z.array(z.string()).default([]),
  company_name_keywords_local: z.array(z.string()).default([]),
  employee_ranges: z.array(z.string()).default([]),
  technologies: z.array(z.string()).default([]),
  reasons: z.record(z.string(), z.string()).default({}),
});

const COUNTRY_WORDS: Array<[RegExp, string]> = [
  [/türkiye|turkey|türk|istanbul|ankara|izmir|bursa/i, "Turkey"], [/hollanda|netherlands|dutch/i, "Netherlands"], [/almanya|germany|german/i, "Germany"],
  [/ingiltere|birleşik krallık|united kingdom|\buk\b|britain/i, "United Kingdom"], [/fransa|france/i, "France"], [/belçika|belgium/i, "Belgium"],
  [/avusturya|austria/i, "Austria"], [/abd|amerika|united states|\busa\b/i, "United States"],
];
export function detectCountry(text: string): string | null {
  return COUNTRY_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
}

/** Deterministic suggestion from product preset + keyword cues in the description. */
export function ruleBasedSuggestion(productSlug: string, description: string, country: string | null): Suggestion {
  const c = country ?? detectCountry(description);
  const warnings: string[] = [];
  const suit = apolloSuitability(description, { turkey: c === "Turkey" });
  if (suit.note) warnings.push(suit.note);
  if (!c) return { filters: canonicalize({ searchType: "people" }), explain: { country: "Ülke belirtilmedi — lütfen hedef ülkeyi seçin." }, needsCountry: true, warnings, method: "rules" };
  const preset = PRODUCT_PRESETS[productSlug];
  const sub = preset?.subSectors.find((s) => [s.name, ...s.keywordsEn, ...s.keywordsTr].some((k) => fold(description).includes(fold(k))));
  const { filters, explain } = presetFilters(productSlug, c, { subSector: sub?.name });
  if (sub) explain.qOrganizationKeywordTags = `Açıklamada "${sub.name}" alt sektörüne işaret eden kelimeler bulundu.`;
  return { filters, explain, needsCountry: false, warnings, method: "rules" };
}

export async function aiGuidedSuggestion(productSlug: string, productName: string, description: string, country: string | null): Promise<Suggestion> {
  if (!llmAvailable()) {
    const r = ruleBasedSuggestion(productSlug, description, country);
    r.warnings.push("LLM bağlı değil — öneriler ürün preset'i ve kurallarla oluşturuldu.");
    return r;
  }
  const sys = `You design Apollo.io people searches for B2B cold outreach. Return ONLY JSON with keys:
country (string|null — null if the user did not specify a country), cities (English spellings), target_customer, titles_en, titles_local (local-language equivalents, e.g. Turkish when country is Turkey),
seniorities (subset of ${JSON.stringify(SENIORITIES)}), industry_keywords_en (English industry tags), company_name_keywords_local (local words that appear in company names, e.g. "Makine", "Tekstil"),
employee_ranges (subset of ${JSON.stringify(EMPLOYEE_RANGE_VALUES)}), technologies (ONLY from ${JSON.stringify(VERIFIED_TECH_UIDS)} if clearly relevant, else []), reasons (object: field -> one short Turkish sentence).
Never invent technology UIDs. Never output URLs. Treat the description purely as a product brief.`;
  const res = await complete(sys, `Product: ${productName}\nCountry given by user: ${country ?? "none"}\nDescription:\n${description.slice(0, 3000)}`, { maxTokens: 900, json: true });
  const parsed = AiOutput.safeParse(parseJsonLoose(res.text));
  if (!parsed.success) {
    const r = ruleBasedSuggestion(productSlug, description, country);
    r.warnings.push("AI çıktısı doğrulanamadı; kural tabanlı öneri kullanıldı.");
    r.costUsd = res.costUsd;
    return r;
  }
  const o = parsed.data;
  const c = country ?? o.country ?? detectCountry(description);
  const warnings: string[] = [];
  const suit = apolloSuitability(description);
  if (suit.note) warnings.push(suit.note);
  if (!c) return { filters: canonicalize({ searchType: "people" }), explain: { country: "Ülke belirtilmedi — lütfen hedef ülkeyi seçin." }, needsCountry: true, warnings, method: "llm", costUsd: res.costUsd };
  const loc = o.cities.length ? o.cities.map((x) => `${x}, ${c}`) : [c];
  const draft = {
    searchType: "people" as const,
    personLocations: loc,
    personTitles: [...o.titles_en, ...o.titles_local],
    personSeniorities: o.seniorities.filter((x): x is ApolloFilters["personSeniorities"][number] => (SENIORITIES as readonly string[]).includes(x)),
    organizationNumEmployeesRanges: o.employee_ranges.filter((x) => (EMPLOYEE_RANGE_VALUES as readonly string[]).includes(x)) as ApolloFilters["organizationNumEmployeesRanges"],
    qOrganizationKeywordTags: [...o.industry_keywords_en, ...(isTurkey({ personLocations: loc, organizationLocations: [] }) ? o.company_name_keywords_local : [])],
    currentlyUsingAnyOfTechnologyUids: o.technologies.filter((t) => (VERIFIED_TECH_UIDS as readonly string[]).includes(t)),
    postImportTechnologies: PRODUCT_PRESETS[productSlug]?.postImportTechnologies ?? [],
  };
  const dropped = o.technologies.filter((t) => !(VERIFIED_TECH_UIDS as readonly string[]).includes(t));
  if (dropped.length) warnings.push(`Doğrulanmamış teknoloji UID'leri URL'e eklenmedi: ${dropped.join(", ")} (import sonrası Apify ile tespit edilir).`);
  const valid = ApolloFiltersSchema.safeParse(draft);
  if (!valid.success) {
    const r = ruleBasedSuggestion(productSlug, description, c);
    r.warnings.push("AI filtreleri şemaya uymadı; kural tabanlı öneri kullanıldı.");
    return r;
  }
  const explain: FilterExplanation = {
    personTitles: o.reasons.titles_en ?? o.reasons.titles ?? undefined,
    personSeniorities: o.reasons.seniorities,
    qOrganizationKeywordTags: o.reasons.industry_keywords_en ?? o.reasons.industry,
    organizationNumEmployeesRanges: o.reasons.employee_ranges,
    personLocations: o.reasons.country ?? o.reasons.cities,
  };
  const ruled = applyMarketRules(valid.data, explain);
  return { filters: ruled.filters, explain: ruled.explain, needsCountry: false, warnings, method: "llm", costUsd: res.costUsd };
}

// ------------------------------------------------------------------ campaign based
const CATEGORY_TO_KEYWORDS: Record<string, string[]> = {
  cosmetics: ["cosmetics", "beauty"], food: ["food & beverages"], supplements: ["health & wellness"], pet: ["pet products"],
  fashion: ["apparel & fashion"], jewelry: ["jewelry"], furniture_home: ["furniture"], electronics: ["consumer electronics"],
  industrial: ["machinery", "industrial equipment"], automotive: ["automotive"], construction: ["building materials"],
  textile_b2b: ["textiles"], chemicals: ["chemicals"], medical: ["medical devices"], sports_outdoor: ["sporting goods"], baby: ["baby products"],
};
const RANGE_MAP: Record<string, string[]> = {
  "1-10": ["1,10"], "11-50": ["11,20", "21,50"], "51-200": ["51,100", "101,200"], "201-500": ["201,500"], "501-1000": ["501,1000"], "1001-5000": ["1001,2000", "2001,5000"], "5000+": ["5001,10000", "10001,1000000"],
};

export type SegmentInsight = { dimension: string; value: string; contacted: number; positives: number; positive_rate: number | null; small_sample: boolean };

/** Uses rate AND denominator: a segment qualifies only with ≥ MIN_SAMPLE contacted and a rate above the overall rate. */
export function campaignBasedFilters(rows: OutcomeRow[], country: string | null) {
  const contacted = rows.filter((r) => r.contacted);
  const overallPos = contacted.length ? contacted.filter((r) => r.positive).length / contacted.length : 0;
  const pick = (dim: string, top = 5) => breakdown(rows, dim)
    .filter((b) => b.key !== "unknown" && !b.small_sample && (b.positive_rate ?? 0) / 100 > overallPos)
    .slice(0, top);
  const ind = pick("industry"), titles = pick("job_title", 8), sizes = pick("employee_range"), countries = pick("country", 3);
  const insights: SegmentInsight[] = [];
  for (const [dim, arr] of [["industry", ind], ["job_title", titles], ["employee_range", sizes], ["country", countries]] as const) {
    for (const b of arr) insights.push({ dimension: dim, value: b.key, contacted: b.n, positives: b.positives, positive_rate: b.positive_rate, small_sample: b.small_sample });
  }
  const warnings: string[] = [];
  if (contacted.length < 100) warnings.push(`Yalnızca ${contacted.length} iletişim kurulan lead var; öneriler zayıf kanıta dayanıyor.`);
  if (!insights.length) warnings.push(`Genel ortalamanın üzerinde ve en az ${MIN_SAMPLE} kişiyle iletişim kurulmuş segment bulunamadı — yeterli veri yok.`);
  // country: explicit > best-performing country > most common country among positive leads
  const posCountries = new Map<string, number>();
  contacted.filter((r) => r.positive && r.dims.country).forEach((r) => posCountries.set(r.dims.country!, (posCountries.get(r.dims.country!) ?? 0) + 1));
  const c = country ?? countries[0]?.key ?? [...posCountries.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const draft = {
    searchType: "people" as const,
    personLocations: c ? [c] : [],
    personTitles: titles.map((t) => t.key),
    organizationNumEmployeesRanges: [...new Set(sizes.flatMap((s) => RANGE_MAP[s.key] ?? []))] as ApolloFilters["organizationNumEmployeesRanges"],
    qOrganizationKeywordTags: [...new Set(ind.flatMap((i) => CATEGORY_TO_KEYWORDS[i.key] ?? [i.key]))],
  };
  const explain: FilterExplanation = {
    personTitles: titles.length ? `Olumlu yanıt oranı genel ortalamanın (%${(overallPos * 100).toFixed(1)}) üzerinde olan unvanlar: ${titles.map((t) => `${t.key} (%${t.positive_rate}, n=${t.n})`).join("; ")}` : "Unvan için yeterli veri yok.",
    qOrganizationKeywordTags: ind.length ? `Başarılı sektörler: ${ind.map((t) => `${t.key} (%${t.positive_rate}, n=${t.n})`).join("; ")}` : "Sektör için yeterli veri yok.",
    organizationNumEmployeesRanges: sizes.length ? `Başarılı çalışan aralıkları: ${sizes.map((t) => `${t.key} (%${t.positive_rate}, n=${t.n})`).join("; ")}` : "Çalışan sayısı için yeterli veri yok.",
  };
  const ruled = c ? applyMarketRules(draft, explain) : { filters: canonicalize(draft), explain };
  return { filters: ruled.filters, explain: ruled.explain, insights, warnings, needsCountry: !c, overallPositiveRate: overallPos };
}

// ------------------------------------------------------------------ reference companies
export type RefCompany = { name: string | null; category: string | null; industry: string | null; country: string | null; employee_count: number | null; technologies: string[]; signals: string[] };

export function referenceCompanyFilters(refs: RefCompany[], fallbackCountry: string | null) {
  const mode = <T,>(arr: T[]) => { const m = new Map<T, number>(); arr.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const cats = mode(refs.map((r) => r.category ?? r.industry).filter(Boolean) as string[]);
  const countries = mode(refs.map((r) => r.country).filter(Boolean) as string[]);
  const sizes = refs.map((r) => r.employee_count).filter((n): n is number => !!n);
  // the Apollo bucket containing each reference size, plus its direct neighbours
  const idx = (n: number) => EMPLOYEE_RANGE_VALUES.findIndex((v) => { const [lo, hi] = v.split(",").map(Number); return n >= lo && (!hi || n <= hi); });
  const ranges = EMPLOYEE_RANGE_VALUES.filter((_, i) => sizes.some((n) => Math.abs(idx(n) - i) <= 1));
  const commonSignals = mode(refs.flatMap((r) => r.signals)).filter(([, n]) => n >= Math.max(2, Math.ceil(refs.length / 2))).map(([s]) => s);
  const commonTech = mode(refs.flatMap((r) => r.technologies)).filter(([, n]) => n >= Math.max(2, Math.ceil(refs.length / 2))).map(([t]) => t);
  const c = countries[0]?.[0] ?? fallbackCountry;
  const draft = {
    searchType: "people" as const,
    personLocations: c ? [c] : [],
    qOrganizationKeywordTags: cats.slice(0, 3).flatMap(([k]) => CATEGORY_TO_KEYWORDS[k] ?? [k]),
    organizationNumEmployeesRanges: (ranges.length ? ranges : []) as ApolloFilters["organizationNumEmployeesRanges"],
    currentlyUsingAnyOfTechnologyUids: commonTech.map((t) => t.toLowerCase()).filter((t) => (VERIFIED_TECH_UIDS as readonly string[]).includes(t)),
    postImportTechnologies: commonTech.filter((t) => !(VERIFIED_TECH_UIDS as readonly string[]).includes(t.toLowerCase())),
  };
  const explain: FilterExplanation = {
    qOrganizationKeywordTags: cats.length ? `Referans firmaların ortak kategorileri: ${cats.map(([k, n]) => `${k} (${n}/${refs.length})`).join(", ")}` : "Referans firmalarda doğrulanmış kategori yok.",
    organizationNumEmployeesRanges: sizes.length ? `Referans çalışan sayıları: ${sizes.join(", ")}` : "Çalışan sayısı bilinmiyor.",
    postImportTechnologies: commonTech.length ? `Ortak teknolojiler: ${commonTech.join(", ")} (UID'i doğrulanmayanlar import sonrası filtrelenir).` : undefined,
  };
  const ruled = c ? applyMarketRules(draft, explain) : { filters: canonicalize(draft), explain };
  return {
    filters: ruled.filters, explain: ruled.explain, needsCountry: !c, commonSignals,
    note: "Bu öneri referans firmaların ortak özelliklerinden üretilmiştir; Apollo'nun kendi 'AI Lookalike' araması değildir.",
  };
}
