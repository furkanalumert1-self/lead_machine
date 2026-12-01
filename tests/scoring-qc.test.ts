import { describe, it, expect } from "vitest";
import { computeScore } from "@/lib/scoring";
import { runQc, enforceCompanyLimit, qcSample } from "@/lib/qc";
import { evaluateSuppression } from "@/lib/suppression";
import type { Signal } from "@/lib/signals/types";

const s = (signal_type: string, status: Signal["status"] = "detected", detected_value: string | null = "x"): Signal =>
  ({ signal_type, status, detected_value, confidence: 0.9, evidence_snippet: "e", evidence_url: "u", detection_method: "regex" });

const company = { industry: "cosmetics", category: "cosmetics", country: "Turkey", employee_count: 40, technologies: ["Shopify"], brand_name_confidence: 0.9, category_confidence: 0.9 };
const icp = { categories: ["cosmetics"], countries: ["Turkey"], employee_min: 11, employee_max: 200, job_titles: ["e-ticaret müdürü", "founder"] };

describe("scoring", () => {
  it("strong ecommerce lead lands in A with reasons", () => {
    const r = computeScore({ profile: "ecommerce", company, icp, researchQuality: "ok",
      contact: { email: "a@b.com", email_verification: "verified", job_title: "Founder", linkedin_url: "x" },
      signals: ["online_store", "ecommerce_platform", "repeat_purchase", "email_capture", "meta_pixel", "google_ads", "whatsapp", "free_shipping"].map((t) => s(t)) });
    expect(r.total).toBeGreaterThanOrEqual(75);
    expect(r.segment).toBe("A");
    expect(r.breakdown.icp_fit.reasons.join(" ")).toContain("matches ICP");
  });
  it("unreachable website is flagged incomplete, not silently C-ranked for research", () => {
    const r = computeScore({ profile: "ecommerce", company: { ...company, category: null, industry: null, category_confidence: 0, brand_name_confidence: 0 }, icp, researchQuality: "unreachable", contact: { email: "a@b.com", email_verification: "verified" }, signals: [] });
    expect(r.researchIncomplete).toBe(true);
    expect(r.breakdown.research_confidence.reasons[0]).toContain("not treated as low potential");
  });
  it("respects product-specific weights/thresholds", () => {
    const cfg = { weights: { icp_fit: 0, buying_signals: 0, product_relevance: 0, contact_quality: 100, research_confidence: 0 }, segments: { A: 90, B: 10 } };
    const r = computeScore({ profile: "export", company, icp: null, researchQuality: "ok", contact: { email: "a@b.com", email_verification: "verified", linkedin_url: "x", persona_role: "decision_maker" }, signals: [] }, cfg);
    expect(r.breakdown.contact_quality.max).toBe(100);
  });
});

const baseQc = {
  email: "a@b.com", emailVerification: "verified", emailVerifiedAt: new Date().toISOString(), employmentVerifiedAt: null, icpFit: true, titleFit: true,
  duplicateOf: null, previouslyContacted: null, suppressions: [], researchStatus: "completed", brandConfidence: 0.9, categoryStatus: "verified",
  variables: { marka: { value: "Lumea", confidence: 0.9, status: "generated", hasEvidence: true }, gozlem_1: { value: "x", confidence: 0.8, status: "generated", hasEvidence: true } },
  requiredVariables: ["marka", "gozlem_1"], segment: "A" as const, score: 80, minScore: 75, productProfile: "ecommerce", onlineStoreDetected: true,
};

describe("quality control", () => {
  it("ready when all checks pass", () => { expect(runQc(baseQc).bucket).toBe("ready_for_approval"); });
  it("excluded beats everything (mandatory unsubscribe)", () => {
    expect(runQc({ ...baseQc, suppressions: [{ level: "email", value: "a@b.com", reason: "unsubscribe", mandatory: true }] }).bucket).toBe("excluded");
  });
  it("unverified emails are not ready by default", () => {
    expect(runQc({ ...baseQc, emailVerification: "unverified" }).bucket).toBe("low_confidence");
    expect(runQc({ ...baseQc, emailVerification: "likely_to_engage" }).bucket).toBe("low_confidence");
    expect(runQc({ ...baseQc, emailVerification: "catch_all" }).bucket).toBe("low_confidence");
    expect(runQc({ ...baseQc, emailVerification: "invalid" }).bucket).toBe("invalid_email");
  });
  it("missing variables or incomplete research => needs_research", () => {
    expect(runQc({ ...baseQc, variables: { marka: baseQc.variables.marka } }).bucket).toBe("needs_research");
    expect(runQc({ ...baseQc, researchStatus: "incomplete" }).bucket).toBe("needs_research");
  });
  it("low-confidence brand/category => low_confidence", () => {
    expect(runQc({ ...baseQc, brandConfidence: 0.4 }).bucket).toBe("low_confidence");
    expect(runQc({ ...baseQc, categoryStatus: "requires_review" }).bucket).toBe("low_confidence");
    expect(runQc({ ...baseQc, segment: "B" }).bucket).toBe("low_confidence");
  });
  it("previously contacted", () => {
    expect(runQc({ ...baseQc, previouslyContacted: { campaign: "X", at: null } }).bucket).toBe("previously_contacted");
  });
  it("company contact limit keeps top-scored", () => {
    const r = enforceCompanyLimit([{ companyId: "c", score: 50 }, { companyId: "c", score: 90 }, { companyId: null, score: 1 }], 1);
    expect(r.kept.map((x) => x.score).sort()).toEqual([1, 90]);
  });
  it("QC sample is max 20 and deterministic with seed", () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    expect(qcSample(items, 20, 42)).toHaveLength(20);
    expect(qcSample(items, 20, 42)).toEqual(qcSample(items, 20, 42));
  });
});

describe("suppression", () => {
  const recs = [
    { level: "email", value: "x@y.com", reason: "unsubscribe", is_mandatory: true, product_id: null, expires_at: null },
    { level: "domain", value: "rakip.com", reason: "competitor", is_mandatory: false, product_id: null, expires_at: null },
    { level: "domain", value: "eski.com", reason: "cooldown", is_mandatory: false, product_id: null, expires_at: "2000-01-01T00:00:00Z" },
    { level: "domain", value: "musteri.com", reason: "customer", is_mandatory: false, product_id: "p1", expires_at: null },
  ];
  it("matches email/domain/subdomain and respects expiry + product scope", () => {
    expect(evaluateSuppression({ email: "X@Y.com", domain: null, companyId: null }, recs, null)[0].mandatory).toBe(true);
    expect(evaluateSuppression({ email: null, domain: "shop.rakip.com", companyId: null }, recs, null)).toHaveLength(1);
    expect(evaluateSuppression({ email: null, domain: "eski.com", companyId: null }, recs, null)).toHaveLength(0);
    expect(evaluateSuppression({ email: null, domain: "musteri.com", companyId: null }, recs, "p2")).toHaveLength(0);
    expect(evaluateSuppression({ email: null, domain: "musteri.com", companyId: null }, recs, "p1")).toHaveLength(1);
  });
});
