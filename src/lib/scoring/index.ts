/**
 * Explainable 100-point lead score. Weights & thresholds are product-configurable.
 * Unknown data earns partial credit and is flagged — it is never silently treated as "bad".
 */
import type { Signal } from "../signals/types";
import { fold } from "../text";

export type ScoringConfig = {
  weights: { icp_fit: number; buying_signals: number; product_relevance: number; contact_quality: number; research_confidence: number };
  segments: { A: number; B: number };
};
export const DEFAULT_SCORING: ScoringConfig = {
  weights: { icp_fit: 30, buying_signals: 25, product_relevance: 20, contact_quality: 15, research_confidence: 10 },
  segments: { A: 75, B: 50 },
};

export type IcpFilters = {
  industries?: string[]; categories?: string[]; countries?: string[];
  employee_min?: number | null; employee_max?: number | null;
  technologies?: string[]; keywords?: string[]; business_model?: string | null;
  job_titles?: string[]; seniorities?: string[]; departments?: string[];
};

export type ScoreInput = {
  profile: "ecommerce" | "export" | "geo" | "generic";
  company: { industry?: string | null; category?: string | null; country?: string | null; employee_count?: number | null; technologies?: string[]; business_model?: string | null; brand_name_confidence?: number | null; category_confidence?: number | null };
  contact: { email?: string | null; email_verification?: string | null; job_title?: string | null; seniority?: string | null; linkedin_url?: string | null; persona_role?: string | null } | null;
  signals: Signal[];
  icp: IcpFilters | null;
  researchQuality: "ok" | "thin" | "unreachable" | "not_researched";
};

type Part = { points: number; max: number; reasons: string[] };

const lc = (s: string | null | undefined) => fold((s ?? ""));
const anyIncludes = (val: string | null | undefined, list: string[] | undefined) => !!val && !!list?.length && list.some((x) => lc(val).includes(lc(x)) || lc(x).includes(lc(val)));

function sigMap(signals: Signal[]) { return new Map(signals.map((s) => [s.signal_type, s])); }
const detected = (m: Map<string, Signal>, t: string) => m.get(t)?.status === "detected";

export function computeScore(input: ScoreInput, cfg: ScoringConfig = DEFAULT_SCORING) {
  const m = sigMap(input.signals);
  const parts: Record<keyof ScoringConfig["weights"], Part> = {
    icp_fit: icpFit(input),
    buying_signals: buyingSignals(input.profile, m),
    product_relevance: productRelevance(input.profile, m, input.company),
    contact_quality: contactQuality(input.contact, input.icp),
    research_confidence: researchConfidence(input),
  };
  const breakdown: Record<string, { points: number; max: number; reasons: string[] }> = {};
  let total = 0;
  for (const [k, p] of Object.entries(parts) as Array<[keyof ScoringConfig["weights"], Part]>) {
    const w = cfg.weights[k];
    const pts = p.max ? Math.round((p.points / p.max) * w * 10) / 10 : 0;
    breakdown[k] = { points: pts, max: w, reasons: p.reasons };
    total += pts;
  }
  const score = Math.round(Math.min(100, total));
  const segment: "A" | "B" | "C" = score >= cfg.segments.A ? "A" : score >= cfg.segments.B ? "B" : "C";
  const researchIncomplete = input.researchQuality !== "ok";
  return { total: score, segment, breakdown, researchIncomplete };
}

function icpFit(i: ScoreInput): Part {
  const r: string[] = [];
  let pts = 0;
  const max = 30;
  const icp = i.icp;
  if (!icp) return { points: 15, max, reasons: ["No active ICP for product — neutral 50% credit"] };
  // industry / category (12)
  if (icp.industries?.length || icp.categories?.length) {
    const ok = anyIncludes(i.company.industry, icp.industries) || anyIncludes(i.company.category, icp.categories) || anyIncludes(i.company.category, icp.industries);
    if (ok) { pts += 12; r.push(`Industry/category matches ICP (${i.company.category ?? i.company.industry})`); }
    else if (!i.company.industry && !i.company.category) { pts += 5; r.push("Industry unknown (partial credit)"); }
    else r.push(`Industry ${i.company.category ?? i.company.industry} not in ICP`);
  } else pts += 8;
  // country (6)
  if (icp.countries?.length) {
    if (anyIncludes(i.company.country, icp.countries)) { pts += 6; r.push(`Country ${i.company.country} in ICP`); }
    else if (!i.company.country) { pts += 3; r.push("Country unknown (partial)"); }
    else r.push(`Country ${i.company.country} outside ICP`);
  } else pts += 4;
  // size (7)
  const n = i.company.employee_count;
  if (icp.employee_min != null || icp.employee_max != null) {
    if (n == null) { pts += 3; r.push("Employee count unknown (partial)"); }
    else if ((icp.employee_min == null || n >= icp.employee_min) && (icp.employee_max == null || n <= icp.employee_max)) { pts += 7; r.push(`Employee count ${n} within ICP range`); }
    else r.push(`Employee count ${n} outside ICP range`);
  } else pts += 4;
  // technologies (5)
  if (icp.technologies?.length) {
    const hit = (i.company.technologies ?? []).filter((t) => anyIncludes(t, icp.technologies));
    if (hit.length) { pts += 5; r.push(`Uses ICP technology: ${hit.join(", ")}`); }
  } else pts += 3;
  return { points: Math.min(pts, max), max, reasons: r };
}

const BUYING: Record<string, Array<[string, number, string]>> = {
  ecommerce: [["email_capture", 3, "Has email capture (list exists to automate)"], ["meta_pixel", 5, "Meta Pixel installed (ad tracking present — activity not verified)"], ["google_ads", 4, "Google Ads tag present"], ["whatsapp", 3, "Uses WhatsApp channel"], ["free_shipping", 4, "Free shipping threshold (AOV lever)"], ["loyalty", 3, "Loyalty program"], ["subscription", 3, "Subscription/recurring delivery"]],
  export: [["export_activity", 7, "Evidence of active export"], ["distributor_network", 4, "Distributor/dealer network"], ["distributor_recruitment", 5, "Distributor application page exists"], ["international_fairs", 4, "International fair participation"], ["quote_form", 3, "Quote request process"], ["sample_request", 2, "Sample request process"]],
  geo: [["online_store", 10, "Online presence with commerce"]],
  generic: [["online_store", 5, "Online store"], ["export_activity", 5, "Export activity"]],
};

function buyingSignals(profile: string, m: Map<string, Signal>): Part {
  const list = BUYING[profile] ?? BUYING.generic;
  const max = list.reduce((a, [, w]) => a + w, 0);
  let pts = 0;
  const r: string[] = [];
  for (const [t, w, label] of list) if (detected(m, t)) { pts += w; r.push(label); }
  if (!r.length) r.push("No buying signals observed on analysed pages");
  return { points: pts, max, reasons: r };
}

function productRelevance(profile: string, m: Map<string, Signal>, company: ScoreInput["company"]): Part {
  const r: string[] = [];
  let pts = 0;
  if (profile === "ecommerce") {
    if (detected(m, "online_store")) { pts += 8; r.push("Sells online"); }
    if (detected(m, "ecommerce_platform")) { pts += 5; r.push(`Platform: ${m.get("ecommerce_platform")!.detected_value}`); }
    if (detected(m, "repeat_purchase")) { pts += 5; r.push("Repeat-purchase category"); }
    if (company.business_model === "b2c" || (!detected(m, "b2b_signals") && detected(m, "online_store"))) { pts += 2; r.push("B2C-oriented"); }
    return { points: pts, max: 20, reasons: r.length ? r : ["No online store evidence"] };
  }
  if (profile === "export") {
    if (detected(m, "manufacturer")) { pts += 8; r.push("Manufacturer"); }
    if (detected(m, "multilingual_site")) { pts += 5; r.push("Multilingual website"); }
    if (detected(m, "export_countries")) { pts += 4; r.push("Names export markets"); }
    if (detected(m, "export_department")) { pts += 3; r.push("Has export/international sales team"); }
    return { points: pts, max: 20, reasons: r.length ? r : ["No export relevance evidence"] };
  }
  return { points: 10, max: 20, reasons: ["Generic profile — neutral"] };
}

const GOOD_VERIFICATION = new Set(["verified", "valid", "deliverable", "1"]);
const BAD_VERIFICATION = new Set(["invalid", "undeliverable", "-1", "bounced"]);

function contactQuality(c: ScoreInput["contact"], icp: IcpFilters | null): Part {
  if (!c) return { points: 0, max: 15, reasons: ["Company-level score (no contact)"] };
  const r: string[] = [];
  let pts = 0;
  const v = lc(c.email_verification);
  if (c.email) { pts += 4; r.push("Has email"); } else r.push("No email");
  if (GOOD_VERIFICATION.has(v)) { pts += 5; r.push("Email verified"); }
  else if (BAD_VERIFICATION.has(v)) { r.push("Email invalid"); }
  else if (v === "catch_all" || v === "risky" || v === "accept_all") { pts += 2; r.push(`Email ${v}`); }
  else r.push("Email not verified");
  if (icp?.job_titles?.length && anyIncludes(c.job_title, icp.job_titles)) { pts += 4; r.push(`Title fits ICP: ${c.job_title}`); }
  else if (c.persona_role === "decision_maker") { pts += 3; r.push("Decision maker"); }
  else if (c.job_title) { pts += 1; r.push(`Title: ${c.job_title}`); }
  if (c.linkedin_url) { pts += 2; r.push("LinkedIn profile known"); }
  return { points: Math.min(pts, 15), max: 15, reasons: r };
}

function researchConfidence(i: ScoreInput): Part {
  const r: string[] = [];
  let pts = 0;
  if (i.researchQuality === "ok") { pts += 4; r.push("Website analysed"); }
  else r.push(i.researchQuality === "not_researched" ? "Website not researched yet" : i.researchQuality === "thin" ? "Website content thin (JS-rendered?) — research incomplete" : "Website unreachable — research incomplete (not treated as low potential)");
  const cc = i.company.category_confidence ?? 0;
  pts += Math.round(cc * 3 * 10) / 10;
  const bc = i.company.brand_name_confidence ?? 0;
  pts += Math.round(bc * 3 * 10) / 10;
  r.push(`Category confidence ${(cc * 100).toFixed(0)}%, brand confidence ${(bc * 100).toFixed(0)}%`);
  return { points: pts, max: 10, reasons: r };
}
