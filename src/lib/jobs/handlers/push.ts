/**
 * Push approved leads to Instantly. Requires a campaign_pushes row with status 'approved' (explicit user approval).
 * Adds leads only — NEVER activates a campaign. Idempotent via:
 *  - Instantly idempotency_key per batch
 *  - our campaign_leads unique (workspace, push_idempotency_key)
 *  - skip_if_in_workspace / skip_if_in_campaign
 */
import { env } from "../../env";
import { InstantlyClient } from "../../integrations/instantly/client";
import { evaluateSuppression, loadSuppressionsFor } from "../../suppression";
import { audit } from "../queue";
import type { JobHandler } from "../types";
import { NonRetryable } from "../errors";
import { suppressionFreshnessProblem } from "../../sync/freshness";
import { buildLeadPayloads } from "../../push";

export const pushToInstantly: JobHandler = async (ctx) => {
  const { pushId } = ctx.job.payload as { pushId: string };
  if (!env.instantlyApiKey) throw new NonRetryable("Instantly not connected");
  const api = new InstantlyClient(env.instantlyApiKey);
  const { data: push } = await ctx.sb.from("campaign_pushes").select("*, campaigns(id, external_id, name)").eq("id", pushId).eq("workspace_id", ctx.ws).single();
  if (!push) throw new NonRetryable("push not found");
  if (!["approved", "running"].includes(push.status)) throw new NonRetryable(`push status is ${push.status}; explicit approval required`);
  const camp = push.campaigns as { id: string; external_id: string; name: string } | null;
  if (!camp?.external_id) throw new NonRetryable("target campaign has no Instantly id");
  const stale = await suppressionFreshnessProblem(ctx.sb, ctx.ws);
  if (stale) {
    // retryable: once polling refreshes suppression data the push continues
    await ctx.sb.from("campaign_pushes").update({ result: { blocked: stale } }).eq("id", pushId);
    await ctx.sb.from("jobs").insert({ workspace_id: ctx.ws, type: "instantly.sync_bounces", payload: { trigger: "manual" }, priority: 5, dedupe_key: "bounces" }).then(() => null, () => null);
    throw new Error(stale);
  }
  await ctx.sb.from("campaign_pushes").update({ status: "running" }).eq("id", pushId);

  const { leads, blocked } = await buildLeadPayloads(ctx.sb, ctx.ws, push.contact_ids, push.variable_mapping ?? {}, null);
  // final suppression re-check right before sending
  const supp = await loadSuppressionsFor(ctx.sb, ctx.ws, leads.flatMap((l) => [l.email, l.domain ?? ""]));
  const sendable = leads.filter((l) => !evaluateSuppression({ email: l.email, domain: l.domain, companyId: l.companyId }, supp, null).length);
  const suppressed = leads.length - sendable.length;
  // already pushed (idempotency)
  const keys = sendable.map((l) => `${pushId}:${l.contactId}`);
  const { data: done } = await ctx.sb.from("campaign_leads").select("push_idempotency_key").eq("workspace_id", ctx.ws).in("push_idempotency_key", keys);
  const doneSet = new Set((done ?? []).map((d) => d.push_idempotency_key));
  const todo = sendable.filter((l) => !doneSet.has(`${pushId}:${l.contactId}`));

  const results: unknown[] = [];
  for (let i = 0; i < todo.length; i += 500) {
    const batch = todo.slice(i, i + 500);
    const res = await api.addLeads({
      campaign_id: camp.external_id,
      leads: batch.map((l) => ({ email: l.email, first_name: l.first_name, last_name: l.last_name, company_name: l.company_name, website: l.website, job_title: l.job_title, custom_variables: l.custom_variables })),
      skip_if_in_workspace: true,
      skip_if_in_campaign: true,
      verify_leads_on_import: push.verify_on_import !== false,
      idempotency_key: `${pushId}-${i / 500}`.slice(0, 128),
    });
    results.push(res);
    const created = new Map((res.created_leads ?? []).map((c) => [c.email?.toLowerCase(), c.id]));
    await ctx.sb.from("campaign_leads").upsert(batch.map((l) => ({
      workspace_id: ctx.ws, campaign_id: camp.id, contact_id: l.contactId, company_id: l.companyId, email: l.email,
      external_lead_id: created.get(l.email) ?? null, custom_variables: l.custom_variables, added_by_app: true, push_idempotency_key: `${pushId}:${l.contactId}`,
      status: created.has(l.email) ? "added" : "skipped_by_instantly",
    })), { onConflict: "campaign_id,email" });
    await ctx.sb.from("review_queue").update({ target_campaign_id: camp.id }).in("contact_id", batch.map((l) => l.contactId));
  }
  // link source Apollo searches → this campaign (search funnel / performance tracking)
  const pushedIds = todo.map((l) => l.contactId);
  if (pushedIds.length) {
    const { data: srcs } = await ctx.sb.from("contacts").select("source_search_id").in("id", pushedIds.slice(0, 1000)).not("source_search_id", "is", null);
    const searchIds = [...new Set((srcs ?? []).map((x) => x.source_search_id as string))];
    if (searchIds.length) await ctx.sb.from("search_campaign_links").upsert(searchIds.map((sid) => ({ search_id: sid, campaign_id: camp.id, workspace_id: ctx.ws, relation: "fed" })), { onConflict: "search_id,campaign_id,relation", ignoreDuplicates: true });
  }
  const summary = { requested: push.contact_ids.length, blockedMissingVars: blocked.length, suppressed, alreadyPushed: doneSet.size, sent: todo.length, instantly: results };
  await ctx.sb.from("campaign_pushes").update({ status: "completed", result: summary }).eq("id", pushId);
  await audit(ctx.sb, ctx.ws, "instantly.leads_added", { actorKind: "worker", entityType: "campaign", entityId: camp.id, details: summary });
  return { done: true, result: summary };
};
