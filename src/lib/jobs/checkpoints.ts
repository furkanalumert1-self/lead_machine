import type { SupabaseClient } from "@supabase/supabase-js";

export async function getCheckpoint(sb: SupabaseClient, ws: string, provider: string, scope: string) {
  const { data } = await sb.from("sync_checkpoints").select("*").eq("workspace_id", ws).eq("provider", provider).eq("scope", scope).maybeSingle();
  return data as null | { cursor: string | null; items_processed: number; status: string };
}

export async function saveCheckpoint(sb: SupabaseClient, ws: string, provider: string, scope: string, p: { cursor?: string | null; addItems?: number; status?: string; error?: string | null; reset?: boolean }) {
  const cur = p.reset ? null : await getCheckpoint(sb, ws, provider, scope);
  const row = {
    workspace_id: ws, provider, scope,
    cursor: p.cursor === undefined ? cur?.cursor ?? null : p.cursor,
    items_processed: (cur?.items_processed ?? 0) + (p.addItems ?? 0),
    status: p.status ?? "in_progress",
    last_error: p.error ?? null,
    completed_at: p.status === "completed" ? new Date().toISOString() : null,
    ...(p.reset ? { started_at: new Date().toISOString() } : {}),
  };
  await sb.from("sync_checkpoints").upsert(row, { onConflict: "workspace_id,provider,scope" });
}
