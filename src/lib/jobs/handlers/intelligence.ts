import { complete, llmAvailable, parseJsonLoose, UNTRUSTED_NOTICE } from "../../llm";
import { REPLY_CATEGORIES } from "../../replies/classify";
import { recordUsage } from "../../costs";
import { proposeIcp, type OutcomeRow } from "../../analytics";
import { loadOutcomeRows } from "../../outcomes";
import { enqueue, notify } from "../queue";
import type { JobHandler } from "../types";

/** LLM fallback for low-confidence reply classification. Manual labels are never overwritten. */
export const classifyReplyLlm: JobHandler = async (ctx) => {
  const { replyId } = ctx.job.payload as { replyId: string };
  if (!llmAvailable()) return { done: true, result: { skipped: "llm not connected" } };
  const { data: r } = await ctx.sb.from("replies").select("id, subject, body_text, manually_classified").eq("id", replyId).single();
  if (!r || r.manually_classified) return { done: true };
  const sys = `You classify B2B cold-email replies. ${UNTRUSTED_NOTICE}\nReturn JSON {"category": one of ${JSON.stringify(REPLY_CATEGORIES)}, "confidence": 0..1, "reason": short English/Turkish explanation}. A positive reply is NOT a closed deal.`;
  const res = await complete(sys, `<reply>\nSubject: ${r.subject ?? ""}\n${(r.body_text ?? "").slice(0, 4000)}\n</reply>`, { maxTokens: 200, json: true });
  await recordUsage(ctx.sb, ctx.ws, { provider: "llm", operation: "classify_reply", costUsd: res.costUsd, units: res.inputTokens + res.outputTokens, jobId: ctx.job.id, metadata: { model: res.model } });
  const j = parseJsonLoose<{ category: string; confidence: number; reason: string }>(res.text);
  if (!j || !REPLY_CATEGORIES.includes(j.category as never)) return { done: true, result: { invalid: res.text.slice(0, 200) } };
  const conf = Math.max(0, Math.min(1, Number(j.confidence) || 0.5));
  await ctx.sb.from("reply_classifications").insert({ workspace_id: ctx.ws, reply_id: r.id, category: j.category, confidence: conf, reason: String(j.reason).slice(0, 500), method: "llm" });
  // AI result stored separately; effective category only changes while no manual label exists
  await ctx.sb.from("replies").update({ ai_category: j.category, ai_confidence: conf, ...(r.manually_classified ? {} : { current_category: j.category, current_confidence: conf }) }).eq("id", r.id);
  return { done: true };
};

/** ICP recommendation from campaign outcomes → stored as a *proposed* version; activation requires user approval. */
export const recommendIcp: JobHandler = async (ctx) => {
  const { productId } = ctx.job.payload as { productId: string };
  const rows: OutcomeRow[] = await loadOutcomeRows(ctx.sb, ctx.ws, { productId });
  const proposal = proposeIcp(rows);
  let { data: profile } = await ctx.sb.from("icp_profiles").select("id").eq("product_id", productId).limit(1).maybeSingle();
  if (!profile) {
    const { data } = await ctx.sb.from("icp_profiles").insert({ workspace_id: ctx.ws, product_id: productId, name: "Default ICP" }).select("id").single();
    profile = data;
  }
  const { data: last } = await ctx.sb.from("icp_versions").select("version, company_filters, person_filters").eq("icp_profile_id", profile!.id).order("version", { ascending: false }).limit(1).maybeSingle();
  if ((ctx.job.payload as { onlyIfChanged?: boolean }).onlyIfChanged && last
    && JSON.stringify(last.company_filters) === JSON.stringify(proposal.company_filters) && JSON.stringify(last.person_filters) === JSON.stringify(proposal.person_filters)) {
    return { done: true, result: { unchanged: true } };
  }
  await ctx.sb.from("icp_versions").insert({
    workspace_id: ctx.ws, icp_profile_id: profile!.id, version: (last?.version ?? 0) + 1, status: "proposed", origin: "ai_recommendation",
    company_filters: proposal.company_filters, person_filters: proposal.person_filters, buying_signals: {},
    rationale: `Basis: ${proposal.basis}. ${proposal.warnings.join(" ")}`, evidence: proposal.evidence,
  });
  await notify(ctx.sb, ctx.ws, "info", "New ICP recommendation awaiting approval", proposal.warnings.join(" ") || undefined);
  return { done: true, result: { warnings: proposal.warnings } };
};

/** Automation rule execution (scheduled discovery + pool replenishment). Pushing to Instantly stays manual. */
export const runAutomation: JobHandler = async (ctx) => {
  const { ruleId } = ctx.job.payload as { ruleId: string };
  const { data: rule } = await ctx.sb.from("automation_rules").select("*").eq("id", ruleId).single();
  if (!rule || !rule.enabled) return { done: true, result: { skipped: "disabled" } };
  const c = rule.config as Record<string, unknown>;
  const now = new Date();
  if (c.weekdays_only && [0, 6].includes(now.getUTCDay())) return { done: true, result: { skipped: "weekend" } };
  if (rule.kind === "replenish_pool" || rule.kind === "weekly_audience") {
    // URL-based workflow: produce audience recommendations + notifications, never API lead pulls
    await enqueue(ctx.sb, ctx.ws, rule.kind === "replenish_pool" ? "pool.monitor" : "audience.weekly", { days: c.days ?? 30, count: c.count ?? 5 }, { dedupeKey: `${rule.kind}:${rule.id}`, priority: 90 });
    await ctx.sb.from("automation_rules").update({ last_run_at: now.toISOString(), last_status: "queued" }).eq("id", rule.id);
    return { done: true };
  }
  // scheduled_discovery (optional, requires Apollo/Prospeo API keys)
  const target = Number(c.daily_company_target ?? 50);
  const params = {
    productId: rule.product_id, provider: (c.provider as string) ?? "apollo", countries: c.countries, industries: c.industries, keywords: c.keywords,
    employeeMin: c.employee_min ?? null, employeeMax: c.employee_max ?? null, companyTarget: target, contactsPerCompany: Number(c.contacts_per_company ?? 2),
    titles: c.titles, seniorities: c.seniorities, minScore: Number(c.min_score ?? 75), excludeContacted: true, websiteResearch: true, maxCostUsd: Number(c.max_daily_cost_usd ?? 5),
  };
  const { data: rj } = await ctx.sb.from("research_jobs").insert({ workspace_id: ctx.ws, kind: "discovery", product_id: rule.product_id, params: { ...params, automationRuleId: rule.id }, status: "running", started_at: now.toISOString() }).select("id").single();
  await enqueue(ctx.sb, ctx.ws, "discovery.run", { researchJobId: rj!.id, params }, { researchJobId: rj!.id, priority: 90 });
  await ctx.sb.from("automation_rules").update({ last_run_at: now.toISOString(), last_status: `started research job ${rj!.id}` }).eq("id", rule.id);
  return { done: true, result: { researchJobId: rj!.id } };
};
