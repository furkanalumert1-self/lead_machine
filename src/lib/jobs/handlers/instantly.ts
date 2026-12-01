import { env } from "../../env";
import { InstantlyClient } from "../../integrations/instantly/client";
import { mapAnalytics, mapCampaign, mapLead, interestToStage } from "../../integrations/instantly/mappers";
import type { InstantlyEmail } from "../../integrations/instantly/types";
import { upsertCompanies, upsertContacts } from "../../entities";
import { enqueue } from "../queue";
import { getCheckpoint, saveCheckpoint } from "../checkpoints";
import type { JobContext, JobHandler } from "../types";
import { classifyReplyRules } from "../../replies/classify";
import { normalizeEmail } from "../../normalize";
import { addSuppression } from "../../suppression";

function client() {
  if (!env.instantlyApiKey) throw new NonRetryable("Instantly integration not connected (INSTANTLY_API_KEY missing)");
  return new InstantlyClient(env.instantlyApiKey);
}

export class NonRetryable extends Error {}

async function setConnection(ctx: JobContext, status: "connected" | "error", err?: string) {
  await ctx.sb.from("integration_connections").upsert(
    { workspace_id: ctx.ws, provider: "instantly", status, last_checked_at: new Date().toISOString(), last_error: err ?? null },
    { onConflict: "workspace_id,provider" },
  );
}

/**
 * Full campaign list sync (resumable). On a completed full pass, campaigns not seen remotely
 * are flagged remote_state='deleted_remotely' — never deleted locally.
 */
export const syncCampaigns: JobHandler = async (ctx) => {
  const api = client();
  const scope = "campaigns";
  const p = ctx.job.payload as { fresh?: boolean; withLeads?: boolean; runId?: string };
  const runId = p.runId ?? ctx.job.id;
  let cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  if (p.fresh !== false && !p.runId) {
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor: null, reset: true });
    cp = null;
  }
  let cursor = cp?.status === "in_progress" ? cp.cursor : null;
  let count = 0;
  try {
    for (;;) {
      const page = await api.listCampaigns({ starting_after: cursor });
      for (const c of page.items ?? []) {
        const { row, steps } = mapCampaign(c);
        const { data: saved, error } = await ctx.sb.from("campaigns")
          .upsert({ workspace_id: ctx.ws, ...row, last_synced_at: new Date().toISOString(), sync_status: "ok", sync_error: null, raw: { ...row.raw, _seen_run: runId } },
            { onConflict: "workspace_id,provider,external_id" })
          .select("id").single();
        if (error) throw error;
        await storeSequences(ctx, saved.id, steps);
        if (p.withLeads !== false) {
          await enqueue(ctx.sb, ctx.ws, "instantly.sync_leads", { campaignId: saved.id, externalId: c.id }, { dedupeKey: `leads:${c.id}`, priority: 50 });
        }
        count++;
      }
      cursor = page.next_starting_after ?? null;
      await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: page.items?.length ?? 0 });
      if (!cursor || !page.items?.length) break;
      if (Date.now() > ctx.deadline) {
        await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", { ...p, runId }, { priority: 40 });
        return { done: true, result: { partial: true, count } };
      }
    }
    // Completed full pass: flag remotely deleted campaigns
    const { data: all } = await ctx.sb.from("campaigns").select("id, raw, remote_state").eq("workspace_id", ctx.ws).eq("provider", "instantly");
    const gone = (all ?? []).filter((r) => (r.raw as Record<string, unknown>)?._seen_run !== runId && r.remote_state === "present").map((r) => r.id);
    if (gone.length) await ctx.sb.from("campaigns").update({ remote_state: "deleted_remotely" }).in("id", gone);
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed" });
    await setConnection(ctx, "connected");
    await enqueue(ctx.sb, ctx.ws, "instantly.sync_metrics", {}, { dedupeKey: "metrics", priority: 60 });
    await ctx.log("info", `Campaign sync completed: ${count} campaigns this run, ${gone.length} flagged deleted remotely`);
    return { done: true, result: { count, deletedRemotely: gone.length } };
  } catch (e) {
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "error", error: String(e) });
    await setConnection(ctx, "error", String(e));
    throw e;
  }
};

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

/** All leads of one campaign, page by page with checkpoint (resumes after interruption). */
export const syncLeads: JobHandler = async (ctx) => {
  const api = client();
  const { campaignId, externalId } = ctx.job.payload as { campaignId: string; externalId: string };
  const scope = `leads:${externalId}`;
  const cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  let cursor = cp && cp.status === "in_progress" ? cp.cursor : null;
  if (!cp || cp.status !== "in_progress") await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor: null, reset: true });
  await ctx.sb.from("campaigns").update({ sync_status: "running" }).eq("id", campaignId);
  let n = 0;
  try {
    for (;;) {
      const page = await api.listLeads({ campaign: externalId, starting_after: cursor, limit: 100 });
      const mapped = (page.items ?? []).map(mapLead);
      await persistLeadPage(ctx, campaignId, mapped);
      n += mapped.length;
      cursor = page.next_starting_after ?? null;
      await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: mapped.length });
      if (!cursor || !page.items?.length) break;
      if (Date.now() > ctx.deadline) return { continue: true, result: { leads: n, partial: true } };
    }
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed" });
    await ctx.sb.from("campaigns").update({ sync_status: "ok", sync_error: null, leads_synced_at: new Date().toISOString(), last_synced_at: new Date().toISOString() }).eq("id", campaignId);
    return { done: true, result: { leads: n } };
  } catch (e) {
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "in_progress", error: String(e) });
    await ctx.sb.from("campaigns").update({ sync_status: "error", sync_error: String(e).slice(0, 500) }).eq("id", campaignId);
    throw e;
  }
};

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

  // keep raw provider record for provenance
  await ctx.sb.from("source_records").insert(mapped.map((m) => ({
    workspace_id: ctx.ws, provider: "instantly", provider_record_id: m.membership.external_lead_id, entity_type: "lead",
    contact_id: m.email ? contactIds.get(m.email) ?? null : null, company_id: m.domain ? companyIds.get(m.domain) ?? null : null,
    raw: m.membership.raw,
  })));

  // contact-level rollups + suppression of bounces/unsubscribes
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

/** Moves the opportunity forward only (never overwrites a manual later stage). */
export async function upsertOpportunityStage(ctx: JobContext, contactId: string, companyId: string | null, campaignId: string | null, stage: string) {
  const { data: ex } = await ctx.sb.from("sales_opportunities").select("id, stage").eq("workspace_id", ctx.ws).eq("contact_id", contactId).maybeSingle();
  if (!ex) {
    await ctx.sb.from("sales_opportunities").insert({ workspace_id: ctx.ws, contact_id: contactId, company_id: companyId, campaign_id: campaignId, stage });
  } else if (STAGE_ORDER.indexOf(stage) > STAGE_ORDER.indexOf(ex.stage)) {
    await ctx.sb.from("sales_opportunities").update({ stage, stage_changed_at: new Date().toISOString() }).eq("id", ex.id);
  }
}

/** Campaign analytics (hourly). Stores a snapshot each run for trend analysis. */
export const syncMetrics: JobHandler = async (ctx) => {
  const api = client();
  const { data: camps } = await ctx.sb.from("campaigns").select("id, external_id").eq("workspace_id", ctx.ws).eq("provider", "instantly").eq("remote_state", "present");
  const idMap = new Map((camps ?? []).map((c) => [c.external_id, c.id]));
  const analytics = await api.campaignAnalytics();
  let n = 0;
  for (const a of analytics ?? []) {
    const localId = idMap.get(a.campaign_id);
    if (!localId) continue;
    let overview: Record<string, number> | null = null;
    try { overview = await api.campaignAnalyticsOverview(a.campaign_id); } catch (e) { await ctx.log("warn", `overview unavailable for ${a.campaign_id}`, String(e)); }
    const m = mapAnalytics(a, overview);
    await ctx.sb.from("campaign_metrics").upsert({ campaign_id: localId, workspace_id: ctx.ws, ...m, metrics_synced_at: new Date().toISOString() }, { onConflict: "campaign_id" });
    await ctx.sb.from("campaign_metric_snapshots").insert({ workspace_id: ctx.ws, campaign_id: localId, metrics: m });
    n++;
    if (Date.now() > ctx.deadline) return { continue: true, result: { n } };
  }
  return { done: true, result: { campaigns: n } };
};

/** Pulls received emails (replies) from Unibox. Endpoint limit is 20 req/min — client throttles. */
export const syncReplies: JobHandler = async (ctx) => {
  const api = client();
  const scope = "emails:received";
  const cp = await getCheckpoint(ctx.sb, ctx.ws, "instantly", scope);
  const p = ctx.job.payload as { since?: string };
  let cursor = cp?.status === "in_progress" ? cp.cursor : null;
  const { data: camps } = await ctx.sb.from("campaigns").select("id, external_id").eq("workspace_id", ctx.ws);
  const idMap = new Map((camps ?? []).map((c) => [c.external_id, c.id]));
  let n = 0;
  for (;;) {
    const page = await api.listEmails({ email_type: "received", starting_after: cursor, min_timestamp_created: p.since });
    for (const e of page.items ?? []) { await storeReply(ctx, e, idMap); n++; }
    cursor = page.next_starting_after ?? null;
    await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { cursor, addItems: page.items?.length ?? 0 });
    if (!cursor || !page.items?.length) break;
    if (Date.now() > ctx.deadline) return { continue: true, result: { n } };
  }
  await saveCheckpoint(ctx.sb, ctx.ws, "instantly", scope, { status: "completed", cursor: null });
  return { done: true, result: { replies: n } };
};

export async function storeReply(ctx: JobContext, e: InstantlyEmail, idMap: Map<string, string>) {
  const from = normalizeEmail(e.from_address_email ?? e.lead);
  const { data: contact } = from ? await ctx.sb.from("contacts").select("id, company_id").eq("workspace_id", ctx.ws).eq("primary_email", from).maybeSingle() : { data: null };
  const text = e.body?.text ?? e.content_preview ?? "";
  const cls = classifyReplyRules({ subject: e.subject ?? "", body: text, isAutoReply: e.is_auto_reply === 1 });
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
    is_auto_reply: e.is_auto_reply === 1 || cls.category === "out_of_office",
    provider_label: e.i_status != null ? String(e.i_status) : null,
    raw: e as unknown as Record<string, unknown>,
  };
  const { data: existing } = await ctx.sb.from("replies").select("id, manually_classified").eq("workspace_id", ctx.ws).eq("external_email_id", e.id).maybeSingle();
  if (existing) {
    await ctx.sb.from("replies").update(row).eq("id", existing.id);
    return;
  }
  const { data: saved, error } = await ctx.sb.from("replies").insert({ ...row, current_category: cls.category, current_confidence: cls.confidence }).select("id").single();
  if (error) throw error;
  await ctx.sb.from("reply_classifications").insert({ workspace_id: ctx.ws, reply_id: saved.id, category: cls.category, confidence: cls.confidence, reason: cls.reason, method: "rules" });
  if (cls.confidence < 0.7 && !row.is_auto_reply) {
    await enqueue(ctx.sb, ctx.ws, "reply.classify_llm", { replyId: saved.id }, { dedupeKey: `cls:${saved.id}`, priority: 120 });
  }
  if (contact?.id) {
    await upsertOpportunityStage(ctx, contact.id, contact.company_id, row.campaign_id, "replied");
    if (cls.category === "unsubscribe" && from) await addSuppression(ctx.sb, ctx.ws, { level: "email", value: from, reason: "unsubscribe", mandatory: true, source: "reply" });
  }
}

/** Webhook events are stored first (fast ACK), then processed here. */
export const processWebhookEvent: JobHandler = async (ctx) => {
  const { eventId } = ctx.job.payload as { eventId: string };
  const { data: ev } = await ctx.sb.from("email_events").select("*").eq("id", eventId).single();
  if (!ev || ev.processed_at) return { done: true };
  const p = ev.payload as Record<string, unknown>;
  const email = normalizeEmail(p.lead_email as string);
  const { data: camp } = p.campaign_id ? await ctx.sb.from("campaigns").select("id").eq("workspace_id", ctx.ws).eq("external_id", p.campaign_id as string).maybeSingle() : { data: null };
  const { data: contact } = email ? await ctx.sb.from("contacts").select("id, company_id").eq("workspace_id", ctx.ws).eq("primary_email", email).maybeSingle() : { data: null };
  await ctx.sb.from("email_events").update({ campaign_id: camp?.id ?? null, contact_id: contact?.id ?? null }).eq("id", ev.id);

  switch (ev.event_type) {
    case "reply_received":
    case "auto_reply_received": {
      const idMap = new Map<string, string>(camp ? [[p.campaign_id as string, camp.id]] : []);
      await storeReply(ctx, {
        id: (p.email_id as string) ?? `wh:${ev.id}`, from_address_email: email ?? undefined, lead: email ?? undefined,
        subject: (p.reply_subject as string) ?? undefined, body: { text: (p.reply_text as string) ?? (p.reply_text_snippet as string), html: p.reply_html as string },
        campaign_id: (p.campaign_id as string) ?? null, timestamp_email: p.timestamp as string, eaccount: p.email_account as string,
        is_auto_reply: ev.event_type === "auto_reply_received" ? 1 : 0,
      }, idMap);
      break;
    }
    case "email_bounced":
      if (email && (p.bounce_type === "hard" || !p.bounce_type)) await addSuppression(ctx.sb, ctx.ws, { level: "email", value: email, reason: "hard_bounce", mandatory: true, source: "webhook" });
      break;
    case "lead_unsubscribed":
      if (email) await addSuppression(ctx.sb, ctx.ws, { level: "email", value: email, reason: "unsubscribe", mandatory: true, source: "webhook" });
      break;
    case "email_sent":
      if (contact) await ctx.sb.from("contacts").update({ last_contacted_at: (p.timestamp as string) ?? new Date().toISOString() }).eq("id", contact.id);
      if (contact) await upsertOpportunityStage(ctx, contact.id, contact.company_id, camp?.id ?? null, "contacted");
      break;
    default: {
      const map: Record<string, string> = {
        lead_interested: "interested", lead_meeting_booked: "meeting_booked", lead_meeting_completed: "demo_completed", lead_closed: "closed_won",
      };
      const stage = map[ev.event_type];
      if (stage && contact) await upsertOpportunityStage(ctx, contact.id, contact.company_id, camp?.id ?? null, stage);
    }
  }
  await ctx.sb.from("email_events").update({ processed_at: new Date().toISOString() }).eq("id", ev.id);
  return { done: true };
};

/** 15-minute status refresh: campaign list (cheap) + lead sync only for active campaigns. */
export const syncStatus: JobHandler = async (ctx) => {
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", { withLeads: false }, { dedupeKey: "campaigns", priority: 40 });
  const { data: active } = await ctx.sb.from("campaigns").select("id, external_id").eq("workspace_id", ctx.ws).in("status", ["active", "running_subsequences"]);
  for (const c of active ?? []) await enqueue(ctx.sb, ctx.ws, "instantly.sync_leads", { campaignId: c.id, externalId: c.external_id }, { dedupeKey: `leads:${c.external_id}`, priority: 70 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_replies", { since: new Date(Date.now() - 2 * 86400_000).toISOString() }, { dedupeKey: "replies", priority: 70 });
  return { done: true, result: { activeCampaigns: active?.length ?? 0 } };
};

/** Daily reconciliation: full re-sync of campaigns + all leads. */
export const reconcile: JobHandler = async (ctx) => {
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_campaigns", { withLeads: true }, { dedupeKey: "campaigns", priority: 80 });
  await enqueue(ctx.sb, ctx.ws, "instantly.sync_replies", {}, { dedupeKey: "replies", priority: 90 });
  return { done: true };
};
