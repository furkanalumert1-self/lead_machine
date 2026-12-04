/**
 * Instantly API V2 — PollingSyncProvider handlers (no webhooks required).
 * Every handler: time-boxed, checkpointed (cursor + last_successful_sync), idempotent upserts,
 * writes a sync_runs row, and never deletes previously stored data on failure.
 */
import { env } from "../../env";
import { InstantlyClient, isAuthError } from "../../integrations/instantly/client";
import { mapAnalytics, mapCampaign, mapLead, interestToStage } from "../../integrations/instantly/mappers";
import { INTEREST_STATUS, type InstantlyEmail } from "../../integrations/instantly/types";
import { upsertCompanies, upsertContacts } from "../../entities";
import { enqueue, notify } from "../queue";
import { getCheckpoint, saveCheckpoint } from "../checkpoints";
import type { JobContext, JobHandler, JobResult } from "../types";
import { classifyReplyRules } from "../../replies/classify";
import { normalizeEmail } from "../../normalize";
import { addSuppression } from "../../suppression";
import { NonRetryable } from "../errors";
import { pollingWindowStart, REPLY_OVERLAP_MINUTES } from "../../sync/polling";

export { NonRetryable };

function client() {
  if (!env.instantlyApiKey) throw new NonRetryable("Instantly integration not connected (INSTANTLY_API_KEY missing)");
  return new InstantlyClient(env.instantlyApiKey);
}

async function setConnection(ctx: JobContext, status: "connected" | "error", err?: string) {
  await ctx.sb.from("integration_connections").upsert(
    { workspace_id: ctx.ws, provider: "instantly", status, last_checked_at: new Date().toISOString(), last_error: err ?? null },
    { onConflict: "workspace_id,provider" },
  );
}

type RunStats = { processed: number; created: number; updated: number };

/**
 * Wraps a handler body with: sync_runs bookkeeping, request counting (api_usage, cost 0),
 * auth-error translation (401/402/403 → non-retryable with a clear message).
 */
async function withRun(ctx: JobContext, resource: string, body: (api: InstantlyClient, stats: RunStats) => Promise<JobResult>): Promise<JobResult> {
  const api = client();
  const stats: RunStats = { processed: 0, created: 0, updated: 0 };
  const trigger = ((ctx.job.payload as { trigger?: string }).trigger ?? "schedule") as string;
  const { data: run } = await ctx.sb.from("sync_runs").insert({ workspace_id: ctx.ws, resource_type: resource, trigger, job_id: ctx.job.id }).select("id").single();
  const finish = async (status: string, error?: string) => {
    if (run) await ctx.sb.from("sync_runs").update({
      status, error: error?.slice(0, 1000) ?? null, records_processed: stats.processed, records_created: stats.created, records_updated: stats.updated,
      request_count: api.requestCount, rate_limited_count: api.rateLimited, finished_at: new Date().toISOString(),
    }).eq("id", run.id);
    if (api.requestCount) await ctx.sb.from("api_usage").insert({ workspace_id: ctx.ws, provider: "instantly", operation: resource, units: api.requestCount, cost_usd: 0, job_id: ctx.job.id, metadata: { rate_limited: api.rateLimited } });
  };
  try {
    const res = await body(api, stats);
    await finish("continue" in res ? "partial" : "succeeded");
    return res;
  } catch (e) {
    if (isAuthError(e)) {
      const msg = e.status === 401 ? "Instantly API anahtarı geçersiz (401). Vercel'deki INSTANTLY_API_KEY değerini kontrol edin."
        : e.status === 402 ? "Instantly çalışma alanında aktif ücretli plan yok (402)."
        : `Instantly API anahtarının bu endpoint için yetkisi yok (403): ${e.url.replace(/^https:\/\/api\.instantly\.ai/, "")}. Anahtarın scope'larını kontrol edin.`;
      await setConnection(ctx, "error", msg);
      await finish("failed", msg);
      throw new NonRetryable(msg);
    }
    await finish("failed", String(e));
    throw e;
  }
}

// =====================================================================
// Capability detection (read-only probes)
// =====================================================================
export const PROBES: Array<{ capability: string; endpoint: string; method?: string; body?: unknown; label: string }> = [
  { capability: "campaigns.list", endpoint: "/campaigns?limit=1", label: "Kampanyalar ve sekanslar" },
  { capability: "campaigns.analytics", endpoint: "/campaigns/analytics", label: "Kampanya metrikleri" },
  { capability: "campaigns.analytics_overview", endpoint: "/campaigns/analytics/overview", label: "Interested / meeting sayıları" },
  { capability: "leads.list", endpoint: "/leads/list", method: "POST", body: { limit: 1 }, label: "Leadler + custom variables" },
  { capability: "emails.list", endpoint: "/emails?limit=1", label: "Unibox (gelen yanıtlar)" },
  { capability: "webhooks.event_types", endpoint: "/webhooks/event-types", label: "Webhook (kullanılmıyor)" },
];

export function classifyProbe(status: number): "available" | "forbidden" | "payment_required" | "unauthorized" | "not_found" | "error" {
  if (status >= 200 && status < 300) return "available";
  if (status === 401) return "unauthorized";
  if (status === 402) return "payment_required";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  return "error";
}

export const detectCapabilities: JobHandler = async (ctx) => withRun(ctx, "capabilities", async (api) => {
  const results = [];
  for (const p of PROBES) {
    const r = await api.probe(p.endpoint, { method: p.method, body: p.body });
    const status = p.capability.startsWith("webhooks") && classifyProbe(r.status) === "available" ? "not_used" : classifyProbe(r.status);
    results.push({ workspace_id: ctx.ws, provider: "instantly", capability: p.capability, endpoint: `${p.method ?? "GET"} /api/v2${p.endpoint}`, status, http_status: r.status, detail: r.detail.slice(0, 200), checked_at: new Date().toISOString() });
  }
  // write endpoints are not probed (no side effects): documented as "not tested"
  await ctx.sb.from("integration_capabilities").upsert(results, { onConflict: "workspace_id,provider,capability" });
  const ok = results.find((r) => r.capability === "campaigns.list")?.status === "available";
  await setConnection(ctx, ok ? "connected" : "error", ok ? undefined : `campaigns.list → ${results[0].http_status} ${results[0].detail}`);
  return { done: true, result: Object.fromEntries(results.map((r) => [r.capability, r.status])) };
});

// =====================================================================
// Campaigns (+ new campaign detection, remote deletion marking)
// =====================================================================
export const syncCampaigns: JobHandler = async (ctx) => withRun(ctx, "campaigns", async (api, stats) => {
  const scope = "campaigns";
  const p = ctx.job.payload as { fresh?: boolean; withLeads?: boolean; runId?: string; startedAt?: string };
  const runId = p.runId ?? ctx.job.id;
  const startedAt = p.startedAt ?? new Date().toISOString();
  let cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  if (!p.runId && (p.fresh || cp?.status !== "in_progress")) {
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor: null, reset: true, resourceType: "campaigns" });
    cp = null;
  }
  let cursor = cp?.status === "in_progress" ? cp.cursor : null;
  for (;;) {
    const page = await api.listCampaigns({ starting_after: cursor });
    const ids = (page.items ?? []).map((c) => c.id);
    const { data: existing } = ids.length ? await ctx.sb.from("campaigns").select("id, external_id, raw").eq("workspace_id", ctx.ws).in("external_id", ids) : { data: [] };
    const exMap = new Map((existing ?? []).map((e) => [e.external_id, e]));
    for (const c of page.items ?? []) {
      const { row, steps } = mapCampaign(c);
      const prev = exMap.get(c.id);
      const unchanged = prev && (prev.raw as Record<string, unknown>)?.timestamp_updated === c.timestamp_updated && (prev.raw as Record<string, unknown>)?.status === c.status;
      const { data: saved, error } = await ctx.sb.from("campaigns")
        .upsert({ workspace_id: ctx.ws, ...row, last_synced_at: new Date().toISOString(), sync_error: null, raw: { ...row.raw, _seen_run: runId } }, { onConflict: "workspace_id,provider,external_id" })
        .select("id").single();
      if (error) throw error;
      stats.processed++;
      if (!prev) stats.created++; else if (!unchanged) stats.updated++;
      if (!unchanged) await storeSequences(ctx, saved.id, steps);
      // new campaign → archive its leads right away; full lead sync only when explicitly requested
      if (!prev || p.withLeads) {
        await enqueue(ctx.sb, ctx.ws, "instantly.sync_leads", { campaignId: saved.id, externalId: c.id, trigger: "schedule" }, { dedupeKey: `leads:${c.id}`, priority: 50 });
      }
    }
    cursor = page.next_starting_after ?? null;
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: page.items?.length ?? 0 });
    if (!cursor || !page.items?.length) break;
    if (Date.now() > ctx.deadline) {
      await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", { ...p, runId, startedAt }, { priority: 40 });
      return { done: true, result: { partial: true, ...stats } };
    }
  }
  // completed full pass → mark campaigns not seen as deleted remotely (never delete locally)
  const { data: all } = await ctx.sb.from("campaigns").select("id, raw, remote_state").eq("workspace_id", ctx.ws).eq("provider", "instantly");
  const gone = (all ?? []).filter((r) => (r.raw as Record<string, unknown>)?._seen_run !== runId && r.remote_state === "present").map((r) => r.id);
  if (gone.length) await ctx.sb.from("campaigns").update({ remote_state: "deleted_remotely" }).in("id", gone);
  await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed", successAt: startedAt });
  await setConnection(ctx, "connected");
  await ctx.log("info", `Campaign sync: ${stats.processed} seen, ${stats.created} new, ${stats.updated} changed, ${gone.length} deleted remotely`);
  return { done: true, result: { ...stats, deletedRemotely: gone.length } };
});

/** Keeps sequence history: if copy changed, old rows become is_current=false and a new version is stored. */
async function storeSequences(ctx: JobContext, campaignId: string, steps: ReturnType<typeof mapCampaign>["steps"]) {
  const { data: cur } = await ctx.sb.from("campaign_sequences").select("step_index, variant_index, sequence_index, subject, body, version").eq("campaign_id", campaignId).eq("is_current", true);
  const sig = (r: { sequence_index: number; step_index: number; variant_index: number; subject: string | null; body: string | null }) =>
    `${r.sequence_index}|${r.step_index}|${r.variant_index}|${r.subject ?? ""}|${r.body ?? ""}`;
  const a = new Set((cur ?? []).map(sig));
  const b = new Set(steps.map(sig));
  if (a.size === b.size && [...a].every((x) => b.has(x))) return;
  const nextVersion = Math.max(0, ...(cur ?? []).map((r) => r.version)) + 1;
  await ctx.sb.from("campaign_sequences").update({ is_current: false }).eq("campaign_id", campaignId).eq("is_current", true);
  if (steps.length) {
    await ctx.sb.from("campaign_sequences").insert(steps.map((s) => ({ workspace_id: ctx.ws, campaign_id: campaignId, ...s, version: nextVersion, is_current: true })));
  }
}

// =====================================================================
// Leads of one campaign (resumable; unchanged leads are skipped)
// =====================================================================
export const syncLeads: JobHandler = async (ctx) => withRun(ctx, "campaign_leads", async (api, stats) => {
  const { campaignId, externalId } = ctx.job.payload as { campaignId: string; externalId: string };
  const scope = `leads:${externalId}`;
  const cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  let cursor = cp && cp.status === "in_progress" ? cp.cursor : null;
  const startedAt = new Date().toISOString();
  if (!cp || cp.status !== "in_progress") await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor: null, reset: true, resourceType: "campaign_leads", campaignId });
  await ctx.sb.from("campaigns").update({ sync_status: "running" }).eq("id", campaignId);
  try {
    for (;;) {
      const page = await api.listLeads({ campaign: externalId, starting_after: cursor, limit: 100 });
      const items = page.items ?? [];
      // skip leads whose Instantly timestamp_updated did not change
      const { data: known } = items.length
        ? await ctx.sb.from("campaign_leads").select("external_lead_id, raw->>timestamp_updated").eq("campaign_id", campaignId).in("external_lead_id", items.map((i) => i.id))
        : { data: [] as Array<Record<string, string>> };
      const knownMap = new Map((known ?? []).map((k) => [k.external_lead_id as string, (k as Record<string, string>).timestamp_updated]));
      const changed = items.filter((i) => !knownMap.has(i.id) || knownMap.get(i.id) !== (i.timestamp_updated as string | undefined));
      await persistLeadPage(ctx, campaignId, changed.map(mapLead));
      stats.processed += items.length;
      stats.created += changed.filter((i) => !knownMap.has(i.id)).length;
      stats.updated += changed.filter((i) => knownMap.has(i.id)).length;
      cursor = page.next_starting_after ?? null;
      await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: items.length, lastProcessedId: items.at(-1)?.id ?? null });
      if (!cursor || !items.length) break;
      if (Date.now() > ctx.deadline) return { continue: true, result: { ...stats, partial: true } };
    }
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed", successAt: startedAt });
    await ctx.sb.from("campaigns").update({ sync_status: "ok", sync_error: null, leads_synced_at: new Date().toISOString(), last_synced_at: new Date().toISOString() }).eq("id", campaignId);
    return { done: true, result: { ...stats } };
  } catch (e) {
    // keep cursor for resume; never delete what was stored
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "error", error: String(e) });
    await ctx.sb.from("campaigns").update({ sync_status: "error", sync_error: String(e).slice(0, 500) }).eq("id", campaignId);
    throw e;
  }
});

export async function persistLeadPage(ctx: JobContext, campaignId: string, mapped: ReturnType<typeof mapLead>[]) {
  if (!mapped.length) return;
  const companyIds = await upsertCompanies(ctx.sb, ctx.ws, mapped.map((m) => m.company), { source: "instantly", confidence: 0.7 });
  const contactIds = await upsertContacts(ctx.sb, ctx.ws, mapped.filter((m) => m.email).map((m) => ({
    ...m.contact, company_id: m.domain ? companyIds.get(m.domain) ?? null : null, lead_source: "instantly", source_campaign_id: campaignId,
  })), { source: "instantly", confidence: 0.7 });

  const rows = mapped.map((m) => ({
    workspace_id: ctx.ws, campaign_id: campaignId,
    contact_id: m.email ? contactIds.get(m.email) ?? null : null,
    company_id: m.domain ? companyIds.get(m.domain) ?? null : null,
    ...m.membership,
  }));
  const { error } = await ctx.sb.from("campaign_leads").upsert(rows, { onConflict: "campaign_id,external_lead_id" });
  if (error) throw error;

  await ctx.sb.from("source_records").insert(mapped.map((m) => ({
    workspace_id: ctx.ws, provider: "instantly", provider_record_id: m.membership.external_lead_id, entity_type: "lead",
    contact_id: m.email ? contactIds.get(m.email) ?? null : null, company_id: m.domain ? companyIds.get(m.domain) ?? null : null,
    raw: m.membership.raw,
  })));

  for (const m of mapped) {
    if (!m.email) continue;
    const cid = contactIds.get(m.email);
    if (!cid) continue;
    const patch: Record<string, unknown> = {};
    if (m.membership.last_contacted_at) patch.last_contacted_at = m.membership.last_contacted_at;
    if ((m.membership.email_reply_count ?? 0) > 0) patch.reply_status = "replied";
    if (Object.keys(patch).length) await ctx.sb.from("contacts").update(patch).eq("id", cid);
    if (m.membership.status === "unsubscribed") await addSuppression(ctx.sb, ctx.ws, { level: "email", value: m.email, reason: "unsubscribe", mandatory: true, source: "instantly" });
    if (m.membership.status === "bounced") await addSuppression(ctx.sb, ctx.ws, { level: "email", value: m.email, reason: "hard_bounce", mandatory: true, source: "instantly" });
    const stage = interestToStage(m.membership.interest_status_code);
    if (stage) await upsertOpportunityStage(ctx, cid, m.domain ? companyIds.get(m.domain) ?? null : null, campaignId, stage);
  }
}

const STAGE_ORDER = ["new", "contacted", "replied", "interested", "meeting_booked", "demo_completed", "proposal_sent", "closed_won", "closed_lost", "churned"];

/** Moves an automatic opportunity forward only. Manually set stages are never changed by automation. */
export async function upsertOpportunityStage(ctx: JobContext, contactId: string, companyId: string | null, campaignId: string | null, stage: string) {
  const { data: ex } = await ctx.sb.from("sales_opportunities").select("id, stage, stage_source").eq("workspace_id", ctx.ws).eq("contact_id", contactId).maybeSingle();
  if (!ex) {
    await ctx.sb.from("sales_opportunities").insert({ workspace_id: ctx.ws, contact_id: contactId, company_id: companyId, campaign_id: campaignId, stage, stage_source: "auto" });
  } else if (ex.stage_source !== "manual" && STAGE_ORDER.indexOf(stage) > STAGE_ORDER.indexOf(ex.stage)) {
    await ctx.sb.from("sales_opportunities").update({ stage, stage_changed_at: new Date().toISOString() }).eq("id", ex.id);
  }
}

// =====================================================================
// Analytics (30 min)
// =====================================================================
export const syncMetrics: JobHandler = async (ctx) => withRun(ctx, "analytics", async (api, stats) => {
  const { data: camps } = await ctx.sb.from("campaigns").select("id, external_id, status").eq("workspace_id", ctx.ws).eq("provider", "instantly").eq("remote_state", "present");
  const idMap = new Map((camps ?? []).map((c) => [c.external_id, c]));
  const analytics = await api.campaignAnalytics();
  const p = ctx.job.payload as { offset?: number };
  const list = (analytics ?? []).filter((a) => idMap.has(a.campaign_id));
  for (let i = p.offset ?? 0; i < list.length; i++) {
    const a = list[i];
    const local = idMap.get(a.campaign_id)!;
    // overview (interested / meetings) only for non-draft campaigns to save requests
    let overview: Record<string, number> | null = null;
    if (local.status !== "draft") {
      try { overview = await api.campaignAnalyticsOverview(a.campaign_id); } catch (e) { if (isAuthError(e)) throw e; await ctx.log("warn", `overview unavailable for ${a.campaign_id}`, String(e)); }
    }
    const m = mapAnalytics(a, overview);
    await ctx.sb.from("campaign_metrics").upsert({ campaign_id: local.id, workspace_id: ctx.ws, ...m, metrics_synced_at: new Date().toISOString() }, { onConflict: "campaign_id" });
    await ctx.sb.from("campaign_metric_snapshots").insert({ workspace_id: ctx.ws, campaign_id: local.id, metrics: m });
    stats.processed++;
    if (Date.now() > ctx.deadline && i + 1 < list.length) return { continue: true, payload: { offset: i + 1 }, result: { ...stats } };
  }
  await saveCheckpoint(ctx.sb, ctx.ws, "instantly", "analytics", { status: "completed", successAt: new Date().toISOString(), resourceType: "analytics" });
  return { done: true, result: { ...stats } };
});

// =====================================================================
// Replies (5 min, incremental with overlap window)
// =====================================================================
export const syncReplies: JobHandler = async (ctx) => withRun(ctx, "replies", async (api, stats) => {
  const scope = "emails:received";
  const cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  const p = ctx.job.payload as { since?: string | null; full?: boolean; cursor?: string | null; startedAt?: string; campaignExternalId?: string };
  // campaign-scoped pass (from the campaign page): reads that campaign's full reply history and never moves the global watermark
  const scoped = !!p.campaignExternalId;
  const startedAt = p.startedAt ?? new Date().toISOString();
  // window start = last success − overlap (late-arriving emails are not missed; duplicates are upserted idempotently)
  const since = p.full || scoped ? null : p.since !== undefined ? p.since : pollingWindowStart(cp?.last_successful_sync ?? null, REPLY_OVERLAP_MINUTES);
  let cursor = p.cursor ?? null;
  const { data: camps } = await ctx.sb.from("campaigns").select("id, external_id").eq("workspace_id", ctx.ws);
  const idMap = new Map((camps ?? []).map((c) => [c.external_id, c.id]));
  for (;;) {
    const page = await api.listEmails({ email_type: "received", campaign_id: p.campaignExternalId, starting_after: cursor, min_timestamp_created: since ?? undefined, sort_order: "desc" });
    for (const e of page.items ?? []) {
      const r = await storeReply(ctx, e, idMap);
      stats.processed++;
      if (r === "created") stats.created++; else if (r === "updated") stats.updated++;
    }
    cursor = page.next_starting_after ?? null;
    if (!cursor || !page.items?.length) break;
    if (Date.now() > ctx.deadline) {
      if (!scoped) await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: stats.processed, resourceType: "replies" });
      return { continue: true, payload: { since, cursor, startedAt, full: p.full, campaignExternalId: p.campaignExternalId }, result: { ...stats } };
    }
  }
  // only now (everything persisted) does the watermark move
  if (!scoped) await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed", cursor: null, addItems: stats.processed, successAt: startedAt, resourceType: "replies" });
  if (stats.created) {
    const { count } = await ctx.sb.from("replies").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).gte("created_at", startedAt).in("current_category", ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request", "referral"]);
    if (count) await notify(ctx.sb, ctx.ws, "info", `${count} yeni olumlu yanıt`, "Yanıt Analizi sayfasından inceleyin.");
  }
  return { done: true, result: { ...stats, since } };
});

/** Returns created | updated | unchanged. Manual classifications and Instantly interest values are preserved. */
export async function storeReply(ctx: JobContext, e: InstantlyEmail, idMap: Map<string, string>): Promise<"created" | "updated" | "unchanged"> {
  const from = normalizeEmail(e.from_address_email ?? e.lead);
  const { data: contact } = from ? await ctx.sb.from("contacts").select("id, company_id").eq("workspace_id", ctx.ws).eq("primary_email", from).maybeSingle() : { data: null };
  const text = e.body?.text ?? e.content_preview ?? "";
  const providerInterest = e.i_status != null ? INTEREST_STATUS[e.i_status] ?? `custom_${e.i_status}` : null;
  const row = {
    workspace_id: ctx.ws,
    campaign_id: e.campaign_id ? idMap.get(e.campaign_id) ?? null : null,
    contact_id: contact?.id ?? null,
    external_email_id: e.id,
    thread_id: e.thread_id ?? null,
    from_email: from,
    to_email: e.eaccount ?? null,
    subject: e.subject ?? null,
    body_text: text.slice(0, 20000),
    body_html: e.body?.html?.slice(0, 50000) ?? null,
    received_at: e.timestamp_email ?? e.timestamp_created ?? null,
    provider_label: e.i_status != null ? String(e.i_status) : null,
    provider_interest_status: providerInterest,
    raw: e as unknown as Record<string, unknown>,
  };
  const { data: existing } = await ctx.sb.from("replies").select("id, body_text, provider_label").eq("workspace_id", ctx.ws).eq("external_email_id", e.id).maybeSingle();
  if (existing) {
    if (existing.body_text === row.body_text && existing.provider_label === row.provider_label) return "unchanged";
    await ctx.sb.from("replies").update(row).eq("id", existing.id);
    return "updated";
  }
  const cls = classifyReplyRules({ subject: e.subject ?? "", body: text, isAutoReply: e.is_auto_reply === 1 });
  const isAuto = e.is_auto_reply === 1 || cls.category === "out_of_office";
  const { data: saved, error } = await ctx.sb.from("replies").insert({
    ...row, is_auto_reply: isAuto, current_category: cls.category, current_confidence: cls.confidence, ai_category: null, ai_confidence: null,
  }).select("id").single();
  if (error) {
    if (error.code === "23505") return "unchanged"; // raced with another poll: idempotent
    throw error;
  }
  await ctx.sb.from("reply_classifications").insert({ workspace_id: ctx.ws, reply_id: saved.id, category: cls.category, confidence: cls.confidence, reason: cls.reason, method: "rules" });
  if (providerInterest) await ctx.sb.from("reply_classifications").insert({ workspace_id: ctx.ws, reply_id: saved.id, category: providerToCategory(providerInterest), confidence: 1, reason: `Instantly interest status: ${providerInterest}`, method: "provider" });
  if (cls.confidence < 0.7 && !isAuto) {
    await enqueue(ctx.sb, ctx.ws, "reply.classify_llm", { replyId: saved.id }, { dedupeKey: `cls:${saved.id}`, priority: 120 });
  }
  if (contact?.id) {
    await upsertOpportunityStage(ctx, contact.id, contact.company_id, row.campaign_id, isAuto ? "contacted" : "replied");
    if (cls.category === "unsubscribe" && from) await addSuppression(ctx.sb, ctx.ws, { level: "email", value: from, reason: "unsubscribe", mandatory: true, source: "reply" });
  }
  return "created";
}

function providerToCategory(s: string): string {
  return ({ interested: "interested", meeting_booked: "meeting_request", meeting_completed: "meeting_request", won: "positive_reply", out_of_office: "out_of_office", not_interested: "not_interested", wrong_person: "wrong_person", lost: "not_interested" } as Record<string, string>)[s] ?? "other";
}

// =====================================================================
// Bounces & unsubscribes (5 min). Feeds mandatory suppression + freshness gate for pushes.
// =====================================================================
export const syncBouncesUnsubscribes: JobHandler = async (ctx) => withRun(ctx, "bounces_unsubscribes", async (api, stats) => {
  const p = ctx.job.payload as { filter?: string; cursor?: string | null; startedAt?: string };
  const startedAt = p.startedAt ?? new Date().toISOString();
  const filters = ["FILTER_VAL_BOUNCED", "FILTER_VAL_UNSUBSCRIBED"];
  let fi = Math.max(0, filters.indexOf(p.filter ?? filters[0]));
  let cursor = p.cursor ?? null;
  while (fi < filters.length) {
    const page = await api.listLeads({ filter: filters[fi], starting_after: cursor, limit: 100 });
    for (const l of page.items ?? []) {
      const email = normalizeEmail(l.email);
      if (!email) continue;
      await addSuppression(ctx.sb, ctx.ws, { level: "email", value: email, reason: filters[fi] === "FILTER_VAL_BOUNCED" ? "hard_bounce" : "unsubscribe", mandatory: true, source: "instantly_poll" });
      stats.processed++;
    }
    cursor = page.next_starting_after ?? null;
    if (!cursor || !page.items?.length) { fi++; cursor = null; }
    if (fi < filters.length && Date.now() > ctx.deadline) return { continue: true, payload: { filter: filters[fi], cursor, startedAt }, result: { ...stats } };
  }
  await saveCheckpoint(ctx.sb, ctx.ws, "instantly", "bounces_unsubscribes", { status: "completed", successAt: startedAt, addItems: stats.processed, resourceType: "bounces_unsubscribes" });
  return { done: true, result: { ...stats } };
});

// =====================================================================
// Active campaign leads (15 min) and full reconciliation (24 h)
// =====================================================================
export const syncActiveLeads: JobHandler = async (ctx) => {
  const { data: active } = await ctx.sb.from("campaigns").select("id, external_id").eq("workspace_id", ctx.ws).eq("remote_state", "present").in("status", ["active", "running_subsequences"]);
  for (const c of active ?? []) await enqueue(ctx.sb, ctx.ws, "instantly.sync_leads", { campaignId: c.id, externalId: c.external_id, trigger: "schedule" }, { dedupeKey: `leads:${c.external_id}`, priority: 70 });
  return { done: true, result: { activeCampaigns: active?.length ?? 0 } };
};

/** Back-compat for schedules created before the polling update. */
export const syncStatus: JobHandler = async (ctx) => {
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", {}, { dedupeKey: "campaigns", priority: 40 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_active_leads", {}, { dedupeKey: "active_leads", priority: 60 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_replies", {}, { dedupeKey: "replies", priority: 30 });
  return { done: true };
};

export const reconcile: JobHandler = async (ctx) => {
  const trigger = (ctx.job.payload as { trigger?: string }).trigger ?? "schedule";
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", { withLeads: true, fresh: true, trigger }, { dedupeKey: "campaigns", priority: 80 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_replies", { since: new Date(Date.now() - 3 * 86400_000).toISOString(), trigger }, { dedupeKey: "replies_reconcile", priority: 90 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_bounces", { trigger }, { dedupeKey: "bounces", priority: 85 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_metrics", { trigger }, { dedupeKey: "metrics", priority: 85 });
  return { done: true };
};

/** Optional (WebhookSyncProvider): processes stored webhook events when a plan supports webhooks. */
export const processWebhookEvent: JobHandler = async (ctx) => {
  const { eventId } = ctx.job.payload as { eventId: string };
  const { data: ev } = await ctx.sb.from("email_events").select("*").eq("id", eventId).single();
  if (!ev || ev.processed_at) return { done: true };
  const p = ev.payload as Record<string, unknown>;
  const email = normalizeEmail(p.lead_email as string);
  if (["email_bounced", "lead_unsubscribed"].includes(ev.event_type) && email) {
    await addSuppression(ctx.sb, ctx.ws, { level: "email", value: email, reason: ev.event_type === "email_bounced" ? "hard_bounce" : "unsubscribe", mandatory: true, source: "webhook" });
  }
  if (ev.event_type === "reply_received") await enqueue(ctx.sb, ctx.ws, "instantly.sync_replies", { trigger: "manual" }, { dedupeKey: "replies", priority: 20 });
  await ctx.sb.from("email_events").update({ processed_at: new Date().toISOString() }).eq("id", ev.id);
  return { done: true };
};
