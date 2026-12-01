import { loadDoc, absUrl, type Doc } from "./util";
import type { AnalysisResult, PageInput, Signal } from "./types";
import { detectTechnologies } from "./technology";
import { detectCategory } from "./category";
import { detectBrand } from "./brand";
import { extractEcommerceSignals } from "./ecommerce";
import { extractExportSignals } from "./export";
import { fold } from "../text";

export type ResearchProfile = "ecommerce" | "export" | "geo" | "generic";

const STATUS_RANK: Record<Signal["status"], number> = { detected: 3, requires_review: 2, not_observed: 1, unknown: 0 };

export function isThin(doc: Doc): boolean {
  // JS-rendered shells often have < 300 chars of visible text
  return doc.text.length < 300;
}

/** Merge signals from several pages: best status wins, then confidence. */
export function mergeSignals(lists: Signal[][]): Signal[] {
  const best = new Map<string, Signal>();
  for (const list of lists) for (const s of list) {
    const cur = best.get(s.signal_type);
    if (!cur || STATUS_RANK[s.status] > STATUS_RANK[cur.status] || (STATUS_RANK[s.status] === STATUS_RANK[cur.status] && s.confidence > cur.confidence)) {
      best.set(s.signal_type, s);
    }
  }
  return [...best.values()];
}

const FOLLOW_UP_PATTERNS: Record<ResearchProfile, RegExp> = {
  ecommerce: /(kargo|shipping|teslimat|delivery|sss|faq|sikca-sorulan|hakkimizda|about|uyelik|bulten|newsletter|kampanya)/i,
  export: /(hakkimizda|about|kurumsal|corporate|urun|product|export|ihracat|distrib|bayi|dealer|iletisim|contact|fuar|fair|exhibition|sertifika|certificat|kalite|quality)/i,
  geo: /(hakkimizda|about|blog|hizmet|service)/i,
  generic: /(hakkimizda|about|iletisim|contact|urun|product)/i,
};

export function pickFollowUpUrls(doc: Doc, profile: ResearchProfile, max = 4): string[] {
  const base = new URL(doc.url);
  const seen = new Set<string>();
  const out: Array<{ url: string; score: number }> = [];
  doc.$("a[href]").each((_, e) => {
    const href = doc.$(e).attr("href") ?? "";
    const abs = absUrl(href, doc.url);
    if (!abs) return;
    const u = new URL(abs);
    if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) return;
    u.hash = "";
    const key = u.pathname.replace(/\/$/, "");
    if (!key || key === "" || seen.has(key)) return;
    seen.add(key);
    const label = fold(`${u.pathname} ${doc.$(e).text()}`).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
    if (FOLLOW_UP_PATTERNS[profile].test(label) && !/\.(pdf|jpg|png|zip)$/i.test(u.pathname)) {
      out.push({ url: u.toString(), score: key.split("/").length });
    }
  });
  return out.sort((a, b) => a.score - b.score).slice(0, max).map((x) => x.url);
}

/** Deterministic analysis of 1..n fetched pages. No LLM involved. */
export function analyzeWebsite(pages: PageInput[], profile: ResearchProfile, opts: { legalName?: string | null; domain?: string | null } = {}): AnalysisResult {
  const ok = pages.filter((p) => p.html && (p.httpStatus ?? 200) < 400);
  if (!ok.length) {
    return { signals: [], technologies: [], brand: { value: null, confidence: 0, candidates: [] }, category: { value: null, confidence: 0, scores: {}, evidence: [] }, pageQuality: "unreachable", followUpUrls: [] };
  }
  const docs = ok.map((p) => loadDoc(p.html, p.url));
  const home = docs[0];
  const thinAll = docs.every(isThin);

  // category from all pages combined (more evidence = more confidence)
  const cats = docs.map(detectCategory);
  const scores: Record<string, number> = {};
  cats.forEach((c) => Object.entries(c.scores).forEach(([k, v]) => (scores[k] = (scores[k] ?? 0) + v)));
  const topCat = cats.reduce((a, b) => (b.confidence > a.confidence ? b : a));
  const category = { ...topCat, scores };

  const brand = detectBrand(home, opts);
  const tech = [...new Set(docs.flatMap((d) => detectTechnologies(d).map((t) => t.name)))];

  const perPage: Signal[][] = docs.map((d) => {
    const thin = isThin(d);
    const list: Signal[] = [];
    if (profile === "ecommerce" || profile === "generic") list.push(...extractEcommerceSignals(d, thin, category.value));
    if (profile === "export" || profile === "generic") list.push(...extractExportSignals(d, thin));
    if (profile === "geo") list.push(...extractEcommerceSignals(d, thin, category.value).filter((s) => ["online_store", "ecommerce_platform"].includes(s.signal_type)));
    return list;
  });
  const signals = mergeSignals(perPage);
  signals.push({
    signal_type: "product_category", detected_value: category.value, status: !category.value ? (thinAll ? "unknown" : "requires_review") : category.confidence >= 0.6 ? "detected" : "requires_review",
    evidence_snippet: category.evidence.join("; ") || null, evidence_url: home.url, detection_method: "keyword", confidence: category.confidence,
  });
  return {
    signals, technologies: tech, brand, category,
    pageQuality: thinAll ? "thin" : "ok",
    followUpUrls: pickFollowUpUrls(home, profile),
  };
}

/** Is a second, controlled research pass worthwhile? (homepage inconclusive on key signals) */
export function needsSecondPass(result: AnalysisResult, profile: ResearchProfile): boolean {
  if (result.pageQuality === "unreachable") return false;
  if (result.pageQuality === "thin") return true;
  const key = profile === "export"
    ? ["export_activity", "distributor_network", "manufacturer"]
    : ["email_capture", "free_shipping", "welcome_incentive"];
  const byType = new Map(result.signals.map((s) => [s.signal_type, s]));
  const unresolved = key.filter((k) => !byType.get(k) || byType.get(k)!.status !== "detected").length;
  return unresolved >= 2 || (result.category.confidence < 0.6);
}

export type { Signal, AnalysisResult, PageInput } from "./types";
