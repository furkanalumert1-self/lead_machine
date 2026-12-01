import type { SupabaseClient } from "@supabase/supabase-js";

export type JobRow = {
  id: string; workspace_id: string; type: string; payload: Record<string, unknown>;
  status: string; attempts: number; max_attempts: number; research_job_id: string | null;
};

export type EnqueueOpts = {
  priority?: number; runAfter?: Date; dedupeKey?: string; maxAttempts?: number; researchJobId?: string;
};

/** Enqueue a job. With dedupeKey, a queued/running duplicate is silently skipped. */
export async function enqueue(sb: SupabaseClient, workspaceId: string, type: string, payload: Record<string, unknown> = {}, o: EnqueueOpts = {}) {
  const { data, error } = await sb.from("jobs").insert({
    workspace_id: workspaceId, type, payload,
    priority: o.priority ?? 100,
    run_after: (o.runAfter ?? new Date()).toISOString(),
    dedupe_key: o.dedupeKey ?? null,
    max_attempts: o.maxAttempts ?? 5,
    research_job_id: o.researchJobId ?? null,
  }).select("id").maybeSingle();
  if (error) {
    if (error.code === "23505") return null; // duplicate in flight
    throw new Error(`enqueue ${type}: ${error.message}`);
  }
  return data?.id as string | null;
}

export async function jobLog(sb: SupabaseClient, workspaceId: string, jobId: string | null, level: "debug" | "info" | "warn" | "error", message: string, data?: unknown) {
  await sb.from("job_logs").insert({ workspace_id: workspaceId, job_id: jobId, level, message, data: data ?? null });
}

export async function audit(sb: SupabaseClient, workspaceId: string, action: string, o: { actorUserId?: string | null; actorKind?: string; entityType?: string; entityId?: string; details?: unknown } = {}) {
  await sb.from("audit_logs").insert({
    workspace_id: workspaceId, action, actor_user_id: o.actorUserId ?? null, actor_kind: o.actorKind ?? "system",
    entity_type: o.entityType ?? null, entity_id: o.entityId ?? null, details: o.details ?? {},
  });
}

export async function notify(sb: SupabaseClient, workspaceId: string, level: "info" | "warn" | "error", title: string, body?: string) {
  await sb.from("notifications").insert({ workspace_id: workspaceId, level, title, body: body ?? null });
}
