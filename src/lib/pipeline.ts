/**
 * Shared enrichment pipeline used by BOTH discovered leads and imported lists:
 * research -> signals -> brand/category validation -> personalization -> scoring -> QC -> Review Queue.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalysisResult, Signal } from "./signals/types";
import { buildEngageVariables, buildExportVariables, type Observation } from "./personalization/engine";
import { computeScore, DEFAULT_SCORING, type IcpFilters, type ScoringConfig } from "./scoring";
import { runQc } from "./qc";
import { evaluateSuppression, loadSuppressionsFor } from "./suppression";

type Sb = SupabaseClient;

export async function persistAnalysis(sb: Sb, ws: string, companyId: string, a: AnalysisResult, snapshotId: string | null) {
  // version signals: old -> is_current=false
  const { data: prev } = await sb.from("company_signals").select("version").eq("company_id", companyId).eq("is_current", true).limit(1).maybeSingle();
  const version = (prev?.version ?? 0) + 1;
  await sb.from("company_signals").update({ is_current: false }).eq("company_id", companyId).eq("is_current", true);
  const rows = a.signals.map((s) => ({ workspace_id: ws, company_id: companyId, snapshot_id: snapshotId, ...s, version, is_current: true }));
  if (a.brand.value) {
    rows.push({ workspace_id: ws, company_id: companyId, snapshot_id: snapshotId, signal_type: "brand_name", detected_value: a.brand.value,
      status: a.brand.confidence >= 0.6 ? "detected" : "requires_review", evidence_snippet: a.brand.candidates.slice(0, 5).map((c) => `${c.source}: ${c.value}`).join(" | "),
      evidence_url: a.signals[0]?.evidence_url ?? null, detection_method: "html_parser", confidence: a.brand.confidence, version, is_current: true });
  }
  if (rows.length) {
    const { error } = await sb.from("company_signals").insert(rows);
    if (error) throw error;
  }

  const { data: company } = await sb.from("companies").select("brand_name, field_sources, category_status, technologies").eq("id", companyId).single();
  const fs = (company?.field_sources ?? {}) as Record<string, { source?: string }>;
  const patch: Record<string, unknown> = {
    research_status: a.pageQuality === "ok" ? "completed" : "incomplete",
    last_researched_at: new Date().toISOString(),
    technologies: [...new Set([...(company?.technologies ?? []), ...a.technologies])],
  };
  // manual brand/category edits are never overwritten by research
  if (fs.brand_name?.source !== "manual") {
    patch.brand_name = a.brand.value;
    patch.brand_name_confidence = a.brand.confidence;
  }
  if (company?.category_status !== "manual") {
    patch.category = a.category.value;
    patch.category_confidence = a.category.confidence;
    patch.category_status = !a.category.value ? "requires_review" : a.category.confidence >= 0.6 ? "verified" : "requires_review";
  }
  await sb.from("companies").update(patch).eq("id", companyId);
}

async function loadCurrentSignals(sb: Sb, companyId: string): Promise<Signal[]> {
  const { data } = await sb.from("company_signals").select("signal_type, detected_value, status, evidence_snippet, evidence_url, detection_method, confidence, id").eq("company_id", companyId).eq("is_current", true);
  return (data ?? []) as unknown as Signal[];
}

/** Generates personalization variables for a company/product, preserving manual edits. */
export async function personalizeCompany(sb: Sb, ws: string, companyId: string, product: { id: string; research_profile: string }, lang: "tr" | "en" = "tr") {
  const { data: company } = await sb.from("companies").select("brand_name, brand_name_confidence, category").eq("id", companyId).single();
  const signals = await loadCurrentSignals(sb, companyId);
  const sigIds = new Map((signals as Array<Signal & { id: string }>).map((s) => [s.signal_type, s.id]));
  const brand = { value: company?.brand_name ?? null, confidence: Number(company?.brand_name_confidence ?? 0) };
  const obs: Observation[] = product.research_profile === "export"
    ? buildExportVariables(signals, brand, lang)
    : buildEngageVariables(signals, brand, company?.category ?? null, lang);

  const { data: existing } = await sb.from("personalization_records").select("id, variable_name, manually_edited, version")
    .eq("company_id", companyId).eq("product_id", product.id).is("contact_id", null).eq("is_current", true);
  const exMap = new Map((existing ?? []).map((e) => [e.variable_name, e]));
  for (const o of obs) {
    const ex = exMap.get(o.variable_name);
    if (ex?.manually_edited) continue; // manual text is sacred
    if (ex) await sb.from("personalization_records").update({ is_current: false }).eq("id", ex.id);
    await sb.from("personalization_records").insert({
      workspace_id: ws, company_id: companyId, product_id: product.id, contact_id: null, variable_name: o.variable_name, value: o.value,
      language: lang, rule_id: o.rule_id, evidence_signal_ids: o.evidence_signal_types.map((t) => sigIds.get(t)).filter(Boolean),
      confidence: o.confidence, status: o.status, version: (ex?.version ?? 0) + 1, is_current: true,
    });
  }
  return obs;
}

export async function getActiveIcp(sb: Sb, productId: string): Promise<IcpFilters | null> {
  const { data } = await sb.from("icp_profiles").select("active_version_id, icp_versions!icp_profiles_active_version_fk(company_filters, person_filters)").eq("product_id", productId).not("active_version_id", "is", null).limit(1).maybeSingle();
  const v = (data as unknown as { icp_versions?: { company_filters: IcpFilters; person_filters: IcpFilters } } | null)?.icp_versions;
  return v ? { ...v.company_filters, ...v.person_filters } : null;
}

/** Score + QC + Review Queue routing for every contact of a company, for one product. */
export async function evaluateCompanyLeads(sb: Sb, ws: string, companyId: string, productId: string, opts: { minScore?: number; requiredVariables?: string[]; targetCampaignId?: string | null } = {}) {
  const { data: product } = await sb.from("products").select("id, research_profile, scoring_config, personalization_variables").eq("id", productId).single();
  if (!product) throw new Error("product not found");
  const cfg = (product.scoring_config ?? DEFAULT_SCORING) as ScoringConfig;
  const icp = await getActiveIcp(sb, productId);
  const { data: company } = await sb.from("companies").select("*").eq("id", companyId).single();
  const { data: contacts } = await sb.from("contacts").select("*, contact_emails(email, verification_status, verified_at, is_primary)").eq("company_id", companyId);
  const signals = await loadCurrentSignals(sb, companyId);
  const { data: vars } = await sb.from("personalization_records").select("variable_name, value, confidence, status, evidence_signal_ids, manually_edited").eq("company_id", companyId).eq("product_id", productId).eq("is_current", true);

  const researchQuality = company.research_status === "completed" ? "ok" : company.research_status === "incomplete" ? "thin" : company.research_status === "failed" ? "unreachable" : "not_researched";
  const required = opts.requiredVariables ?? (product.personalization_variables?.length ? product.personalization_variables : product.research_profile === "export" ? ["marka", "gozlem_1"] : ["marka", "altyapi", "gozlem_1", "gozlem_2"]);
  const variables = Object.fromEntries((vars ?? []).map((v) => [v.variable_name, {
    value: v.value, confidence: v.confidence == null ? null : Number(v.confidence), status: v.manually_edited ? "manual" : v.status,
    hasEvidence: v.manually_edited || (v.evidence_signal_ids?.length ?? 0) > 0 || v.variable_name === "gozlem_2" && !!v.value,
  }]));

  const allContacts = contacts ?? [];
  const supp = await loadSuppressionsFor(sb, ws, [company.domain, companyId, ...allContacts.map((c) => c.primary_email)].filter(Boolean));
  const emails = allContacts.map((c) => c.primary_email).filter(Boolean);
  const { data: prior } = emails.length
    ? await sb.from("campaign_leads").select("email, last_contacted_at, campaigns(name)").eq("workspace_id", ws).in("email", emails).not("last_contacted_at", "is", null)
    : { data: [] as Array<{ email: string; last_contacted_at: string; campaigns: { name: string } | null }> };

  const onlineStore = signals.find((s) => s.signal_type === "online_store");
  const results = [];
  for (const c of allContacts) {
    const ce = (c.contact_emails ?? []).find((e: { is_primary: boolean }) => e.is_primary) ?? (c.contact_emails ?? [])[0];
    const score = computeScore({
      profile: product.research_profile, signals, icp, researchQuality,
      company: { ...company, technologies: company.technologies, brand_name_confidence: Number(company.brand_name_confidence ?? 0), category_confidence: Number(company.category_confidence ?? 0) },
      contact: { email: c.primary_email, email_verification: ce?.verification_status ?? null, job_title: c.job_title, seniority: c.seniority, linkedin_url: c.linkedin_url, persona_role: c.persona_role },
    }, cfg);
    const segment = c.segment_manual ? c.segment : score.segment;
    await sb.from("lead_scores").update({ is_current: false }).eq("contact_id", c.id).eq("product_id", productId).eq("is_current", true);
    await sb.from("lead_scores").insert({ workspace_id: ws, contact_id: c.id, company_id: companyId, product_id: productId, total: score.total, segment: score.segment, breakdown: score.breakdown, research_incomplete: score.researchIncomplete, config_snapshot: cfg });
    await sb.from("contacts").update({ lead_score: score.total, segment, research_status: company.research_status, personalization_status: Object.values(variables).every((v) => (v as { value: string | null }).value) ? "generated" : "needs_research", assigned_product_id: c.assigned_product_id ?? productId }).eq("id", c.id);

    const p = (prior ?? []).find((x) => x.email === c.primary_email) as { last_contacted_at: string; campaigns: { name: string } | null } | undefined;
    const qc = runQc({
      email: c.primary_email, emailVerification: ce?.verification_status ?? null, emailVerifiedAt: ce?.verified_at ?? null,
      employmentVerifiedAt: c.employment_verified_at, icpFit: icp ? score.breakdown.icp_fit.points >= score.breakdown.icp_fit.max * 0.6 : null,
      titleFit: icp?.job_titles?.length ? !!c.job_title && icp.job_titles.some((t) => c.job_title.toLowerCase().includes(t.toLowerCase())) : null,
      duplicateOf: null, previouslyContacted: p ? { campaign: p.campaigns?.name ?? "?", at: p.last_contacted_at } : null,
      suppressions: evaluateSuppression({ email: c.primary_email, domain: company.domain, companyId }, supp, productId),
      researchStatus: company.research_status, brandConfidence: Number(company.brand_name_confidence ?? 0), categoryStatus: company.category_status,
      variables, requiredVariables: required, segment, score: score.total, minScore: opts.minScore ?? cfg.segments.A,
      productProfile: product.research_profile, onlineStoreDetected: onlineStore ? onlineStore.status === "detected" : null,
    });
    const { data: rq } = await sb.from("review_queue").select("id, bucket").eq("workspace_id", ws).eq("contact_id", c.id).eq("product_id", productId).maybeSingle();
    // decisions already taken by the user are kept
    if (rq && ["approved", "rejected"].includes(rq.bucket)) { results.push({ contactId: c.id, bucket: rq.bucket, score: score.total }); continue; }
    const row = { workspace_id: ws, contact_id: c.id, company_id: companyId, product_id: productId, bucket: qc.bucket, reasons: qc.reasons, qc_checks: qc.checks, target_campaign_id: opts.targetCampaignId ?? null };
    if (rq) await sb.from("review_queue").update(row).eq("id", rq.id);
    else await sb.from("review_queue").insert(row);
    results.push({ contactId: c.id, bucket: qc.bucket, score: score.total });
  }
  return results;
}
