/**
 * Job runner shared by the standalone worker (worker/index.ts) and the Vercel cron route.
 * - claims jobs with SKIP LOCKED (claim_jobs RPC)
 * - time-boxed: handlers checkpoint and return { continue } before the deadline
 * - retries with exponential backoff; NonRetryable errors fail immediately
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { jobLog, enqueue, type JobRow } from "./queue";
import type { JobHandler, JobContext } from "./types";
import * as instantly from "./handlers/instantly";
import { researchWebsites } from "./handlers/research";
import { processImport } from "./handlers/import";
import { runDiscovery } from "./handlers/discovery";
import { pushToInstantly } from "./handlers/push";
import { runLookalike } from "./handlers/lookalike";
import { classifyReplyLlm, recommendIcp, runAutomation } from "./handlers/intelligence";

export const HANDLERS: Record<string, JobHandler> = {
  "instantly.sync_campaigns": instantly.syncCampaigns,
  "instantly.sync_leads": instantly.syncLeads,
  "instantly.sync_metrics": instantly.syncMetrics,
  "instantly.sync_replies": instantly.syncReplies,
  "instantly.sync_status": instantly.syncStatus,
  "instantly.reconcile": instantly.reconcile,
  "instantly.webhook_event": instantly.processWebhookEvent,
  "research.websites": researchWebsites,
  "import.process": processImport,
  "discovery.run": runDiscovery,
  "lookalike.run": runLookalike,
  "push.instantly": pushToInstantly,
  "reply.classify_llm": classifyReplyLlm,
  "icp.recommend": recommendIcp,
  "automation.run": runAutomation,
};

export async function runJob(sb: SupabaseClient, job: JobRow, budgetMs: number) {
  const handler = HANDLERS[job.type];
  const log: JobContext["log"] = (level, msg, data) => jobLog(sb, job.workspace_id, job.id, level, msg, data);
  if (!handler) {
    await sb.from("jobs").update({ status: "dead", last_error: `No handler for ${job.type}`, finished_at: new Date().toISOString() }).eq("id", job.id);
    return;
  }
  const ctx: JobContext = { sb, job, ws: job.workspace_id, deadline: Date.now() + budgetMs, log };
  try {
    const res = await handler(ctx);
    if ("continue" in res) {
      await sb.from("jobs").update({
        status: "queued", attempts: Math.max(0, job.attempts - 1), // continuation is not a failed attempt
        run_after: new Date(Date.now() + (res.delayMs ?? 0)).toISOString(), locked_by: null, locked_at: null,
        payload: res.payload ? { ...job.payload, ...res.payload } : job.payload, result: res.result ?? null,
      }).eq("id", job.id);
    } else {
      await sb.from("jobs").update({ status: "succeeded", result: res.result ?? null, finished_at: new Date().toISOString(), locked_by: null }).eq("id", job.id);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const nonRetryable = e instanceof instantly.NonRetryable;
    const dead = nonRetryable || job.attempts >= job.max_attempts;
    await log("error", msg, { attempt: job.attempts, nonRetryable });
    await sb.from("jobs").update({
      status: dead ? (nonRetryable ? "failed" : "dead") : "queued", last_error: msg.slice(0, 2000), locked_by: null, locked_at: null,
      run_after: new Date(Date.now() + Math.min(3600_000, 30_000 * 2 ** job.attempts)).toISOString(),
      finished_at: dead ? new Date().toISOString() : null,
    }).eq("id", job.id);
    if (dead && job.research_job_id) await sb.from("research_jobs").update({ status: "failed", error: msg.slice(0, 1000) }).eq("id", job.research_job_id);
  }
}

/** Claims and runs jobs until `totalMs` elapses. Returns number processed. */
export async function drain(sb: SupabaseClient, workerId: string, totalMs: number, opts: { perJobMs?: number; concurrency?: number } = {}) {
  const end = Date.now() + totalMs;
  let processed = 0;
  while (Date.now() < end - 5000) {
    const { data: jobs, error } = await sb.rpc("claim_jobs", { p_worker: workerId, p_limit: opts.concurrency ?? 3 });
    if (error) throw error;
    if (!jobs?.length) break;
    const budget = Math.min(opts.perJobMs ?? 45_000, end - Date.now() - 3000);
    await Promise.all((jobs as JobRow[]).map((j) => runJob(sb, j, budget)));
    processed += jobs.length;
  }
  return processed;
}

/** Default recurring schedules (editable in Automations → Sync schedule). */
export const DEFAULT_SCHEDULES = [
  { job_type: "instantly.sync_status", interval_minutes: 15 },
  { job_type: "instantly.sync_metrics", interval_minutes: 60 },
  { job_type: "instantly.reconcile", interval_minutes: 1440 },
];

/** Enqueue due scheduled_jobs + automation rules. Safe to call every minute. */
export async function tickScheduler(sb: SupabaseClient) {
  const now = new Date();
  const { data: due } = await sb.from("scheduled_jobs").select("*").eq("enabled", true).lte("next_run_at", now.toISOString()).limit(100);
  for (const s of due ?? []) {
    await enqueue(sb, s.workspace_id, s.job_type, s.payload ?? {}, { dedupeKey: `sched:${s.job_type}:${JSON.stringify(s.payload ?? {})}`, priority: 60 });
    await sb.from("scheduled_jobs").update({ last_run_at: now.toISOString(), next_run_at: new Date(now.getTime() + s.interval_minutes * 60_000).toISOString() }).eq("id", s.id);
  }
  // automation rules: once per day per rule (scheduled_discovery) / hourly check (replenish_pool)
  const { data: rules } = await sb.from("automation_rules").select("id, workspace_id, kind, last_run_at, config").eq("enabled", true);
  for (const r of rules ?? []) {
    const every = r.kind === "replenish_pool" ? 3600_000 : 86400_000 - 600_000;
    if (r.last_run_at && now.getTime() - new Date(r.last_run_at).getTime() < every) continue;
    const runHour = Number((r.config as Record<string, unknown>)?.run_hour_utc ?? 6);
    if (r.kind === "scheduled_discovery" && now.getUTCHours() < runHour) continue;
    await enqueue(sb, r.workspace_id, "automation.run", { ruleId: r.id }, { dedupeKey: `auto:${r.id}`, priority: 90 });
  }
  return { scheduled: due?.length ?? 0 };
}
