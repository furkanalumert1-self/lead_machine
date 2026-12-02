import { NextResponse } from "next/server";
import { getSessionContext, getServerClient } from "@/lib/supabase/server";

/** Notification center: latest 20 (RLS-scoped) + mark all read. */
export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = await getServerClient();
  const { data } = await sb.from("notifications").select("id, title, body, level, created_at, read_at").eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(20);
  return NextResponse.json({ items: data ?? [] }, { headers: { "cache-control": "no-store" } });
}
export async function POST() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = await getServerClient();
  await sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("workspace_id", ctx.workspaceId).is("read_at", null);
  return NextResponse.json({ ok: true });
}
