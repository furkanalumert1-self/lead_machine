import type { SupabaseClient } from "@supabase/supabase-js";

export type Checkpoint = {
  cursor: string | null; items_processed: number; status: string;
  last_successful_sync: string | null; last_attempted_sync: string | null; retry_count: number;
};

export async function getCheckpoint(sb: SupabaseClient, ws: string, provider: string, scope: string): Promise<Checkpoint | null> {
  const { data } = await sb.from("sync_checkpoints").select("*").eq("workspace_id", ws).eq("provider", provider).eq("scope", scope).maybeSingle();
  return data as Checkpoint | null;
}

/**
 * Checkpoint update. `successAt` moves the incremental watermark (last_successful_sync) and must only be
 * passed after all records of the run were persisted.
 */
export async function saveCheckpoint(sb: SupabaseClient, ws: string, provider: string, scope: string, p: {
  cursor?: string | null; addItems?: number; status?: string; error?: string | null; reset?: boolean;
  resourceType?: string; campaignId?: string; successAt?: string; lastProcessedId?: string | null; nextSyncAt?: string;
}) {
  const cur = await getCheckpoint(sb, ws, provider, scope);
  const now = new Date().toISOString();
  const status = p.status ?? "in_progress";
  const row: Record<string, unknown> = {
    workspace_id: ws, provider, scope,
    cursor: p.cursor === undefined ? (p.reset ? null : cur?.cursor ?? null) : p.cursor,
    items_processed: (p.reset ? 0 : cur?.items_processed ?? 0) + (p.addItems ?? 0),
    status,
    last_error: p.error ?? null,
    last_attempted_sync: now,
    retry_count: status === "error" ? (cur?.retry_count ?? 0) + 1 : status === "completed" ? 0 : cur?.retry_count ?? 0,
    completed_at: status === "completed" ? now : null,
  };
  if (p.reset) row.started_at = now;
  if (p.resourceType) row.resource_type = p.resourceType;
  if (p.campaignId) row.campaign_id = p.campaignId;
  if (p.successAt) row.last_successful_sync = p.successAt;
  if (p.lastProcessedId !== undefined) row.last_processed_id = p.lastProcessedId;
  if (p.nextSyncAt) row.next_sync_at = p.nextSyncAt;
  await sb.from("sync_checkpoints").upsert(row, { onConflict: "workspace_id,provider,scope" });
}
