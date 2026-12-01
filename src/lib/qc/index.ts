/**
 * Lead Quality Control — every check is explicit and explainable.
 * Result decides the Review Queue bucket.
 */
import type { SuppressionHit } from "../suppression";

export type QcInput = {
  email: string | null;
  emailVerification: string | null;        // provider raw value
  emailVerifiedAt: string | null;
  employmentVerifiedAt: string | null;
  icpFit: boolean | null;
  titleFit: boolean | null;
  duplicateOf: string | null;
  previouslyContacted: { campaign: string; at: string | null } | null;
  suppressions: SuppressionHit[];
  researchStatus: string;                   // completed | incomplete | ...
  brandConfidence: number | null;
  categoryStatus: string;                   // verified | requires_review | ...
  variables: Record<string, { value: string | null; confidence: number | null; status: string; hasEvidence: boolean }>;
  requiredVariables: string[];
  segment: "A" | "B" | "C" | null;
  score: number | null;
  minScore: number;
  productProfile: string;
  onlineStoreDetected: boolean | null;
  verificationMaxAgeDays?: number;
  allowUnverified?: boolean;
};

export type QcCheck = { id: string; label: string; pass: boolean | null; detail?: string; blocking: boolean };
export type Bucket = "ready_for_approval" | "needs_research" | "low_confidence" | "invalid_email" | "duplicate" | "previously_contacted" | "excluded";

const VALID = new Set(["verified", "valid", "deliverable"]);
const INVALID = new Set(["invalid", "undeliverable", "bounced", "hard_bounce", "disposable", "spamtrap"]);

export function runQc(i: QcInput, now = new Date()): { checks: QcCheck[]; bucket: Bucket; reasons: string[] } {
  const maxAge = i.verificationMaxAgeDays ?? 30;
  const v = (i.emailVerification ?? "").toLowerCase();
  const verifiedFresh = !!i.emailVerifiedAt && (now.getTime() - new Date(i.emailVerifiedAt).getTime()) / 86400000 <= maxAge;
  const missingVars = i.requiredVariables.filter((n) => !i.variables[n]?.value);
  const unsupported = Object.entries(i.variables).filter(([, x]) => x.value && !x.hasEvidence && x.status !== "manual").map(([k]) => k);
  const lowConfVars = Object.entries(i.variables).filter(([, x]) => x.value && x.status !== "manual" && (x.confidence ?? 0) < 0.6).map(([k]) => k);
  const mandatorySupp = i.suppressions.filter((s) => s.mandatory);

  const checks: QcCheck[] = [
    { id: "email_present", label: "E-posta mevcut", pass: !!i.email, blocking: true },
    { id: "email_verified", label: "E-posta doğrulanmış", pass: VALID.has(v) ? true : INVALID.has(v) ? false : i.allowUnverified ? true : false, detail: v || "not verified", blocking: true },
    { id: "verification_fresh", label: `Doğrulama ${maxAge} günden yeni`, pass: verifiedFresh, detail: i.emailVerifiedAt ?? "never", blocking: false },
    { id: "still_employed", label: "Kişi hâlâ firmada", pass: i.employmentVerifiedAt ? true : null, detail: i.employmentVerifiedAt ? `verified ${i.employmentVerifiedAt}` : "unknown — provider data only", blocking: false },
    { id: "icp_fit", label: "Firma ICP'ye uyuyor", pass: i.icpFit, blocking: false },
    { id: "title_fit", label: "Pozisyon uygun", pass: i.titleFit, blocking: false },
    { id: "no_duplicate", label: "Duplicate yok", pass: !i.duplicateOf, detail: i.duplicateOf ?? undefined, blocking: true },
    { id: "not_contacted", label: "Daha önce iletişim kurulmamış", pass: !i.previouslyContacted, detail: i.previouslyContacted ? `${i.previouslyContacted.campaign} @ ${i.previouslyContacted.at ?? "?"}` : undefined, blocking: true },
    { id: "not_unsubscribed", label: "Unsubscribe / bounce kaydı yok", pass: !mandatorySupp.length, detail: mandatorySupp.map((s) => s.reason).join(", ") || undefined, blocking: true },
    { id: "not_excluded", label: "Exclusion list dışında", pass: !i.suppressions.length, detail: i.suppressions.map((s) => `${s.level}:${s.reason}`).join(", ") || undefined, blocking: true },
    { id: "research_done", label: "Web sitesi araştırması tamamlandı", pass: i.researchStatus === "completed", detail: i.researchStatus, blocking: true },
    { id: "brand_ok", label: "Marka adı doğru", pass: (i.brandConfidence ?? 0) >= 0.6 || i.variables.marka?.status === "manual", detail: `confidence ${i.brandConfidence ?? 0}`, blocking: false },
    { id: "category_ok", label: "Kategori doğrulanmış", pass: ["verified", "manual"].includes(i.categoryStatus), detail: i.categoryStatus, blocking: false },
    { id: "category_consistent", label: "Gözlemler kategoriyle uyumlu", pass: i.productProfile !== "ecommerce" || i.onlineStoreDetected !== false, detail: i.onlineStoreDetected === false ? "No online store observed — e-commerce observations may not fit" : undefined, blocking: false },
    { id: "vars_ready", label: "Kişiselleştirme değişkenleri hazır", pass: !missingVars.length, detail: missingVars.join(", ") || undefined, blocking: true },
    { id: "vars_evidence", label: "Gözlemler kanıtla destekleniyor", pass: !unsupported.length, detail: unsupported.join(", ") || undefined, blocking: true },
    { id: "score_min", label: `Minimum skor ${i.minScore}`, pass: i.score != null && i.score >= i.minScore, detail: `${i.score ?? "—"}`, blocking: false },
  ];

  const reasons = checks.filter((c) => c.pass === false).map((c) => c.label + (c.detail ? ` (${c.detail})` : ""));
  let bucket: Bucket;
  if (i.suppressions.length) bucket = "excluded";
  else if (i.duplicateOf) bucket = "duplicate";
  else if (i.previouslyContacted) bucket = "previously_contacted";
  else if (!i.email || INVALID.has(v)) bucket = "invalid_email";
  else if (i.researchStatus !== "completed" || missingVars.length) bucket = "needs_research";
  else if (lowConfVars.length || (i.brandConfidence ?? 0) < 0.6 || !["verified", "manual"].includes(i.categoryStatus) || i.onlineStoreDetected === false && i.productProfile === "ecommerce" || i.segment === "B") bucket = "low_confidence";
  else if (!VALID.has(v) && !i.allowUnverified) {
    // likely_to_engage / catch-all / unverified: wait in review, never treated as verified
    bucket = "low_confidence";
    reasons.push(`E-posta doğrulanmamış (${v || "durum yok"}) — likely_to_engage ve catch-all doğrulanmış sayılmaz; aktarım öncesi doğrulama gerekir`);
  }
  else bucket = "ready_for_approval";
  if (bucket === "low_confidence" && lowConfVars.length) reasons.push(`Low-confidence variables: ${lowConfVars.join(", ")}`);
  if (bucket === "low_confidence" && i.segment === "B") reasons.push("Segment B — manual review recommended");
  return { checks, bucket, reasons };
}

/** Account-level outreach rule: max N contacts per company per window, no simultaneous sends. */
export function enforceCompanyLimit<T extends { companyId: string | null; score: number | null }>(leads: T[], perCompany: number): { kept: T[]; dropped: T[] } {
  const byCo = new Map<string, T[]>();
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const l of leads) {
    if (!l.companyId) { kept.push(l); continue; }
    const arr = byCo.get(l.companyId) ?? [];
    arr.push(l);
    byCo.set(l.companyId, arr);
  }
  for (const arr of byCo.values()) {
    arr.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    kept.push(...arr.slice(0, perCompany));
    dropped.push(...arr.slice(perCompany));
  }
  return { kept, dropped };
}

/** Random sample of N leads for the pre-push QC spot check (deterministic with seed for reproducibility). */
export function qcSample<T>(items: T[], n = 20, seed = Date.now()): T[] {
  const a = [...items];
  let s = seed % 2147483647 || 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
