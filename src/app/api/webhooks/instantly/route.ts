import { NextResponse } from "next/server";
import { timingSafeEqual, createHash } from "node:crypto";
import { env } from "@/lib/env";
import { getAdminClient } from "@/lib/supabase/admin";
import { enqueue } from "@/lib/jobs/queue";

export const runtime = "nodejs";

/**
 * Instantly webhook receiver. Instantly does not document payload signatures; instead we register the
 * webhook with a custom header (x-callypso-secret) and compare it in constant time.
 * URL: /api/webhooks/instantly?ws=<workspace_id>
 */
export async function POST(req: Request) {
  const secret = env.instantlyWebhookSecret;
  const got = req.headers.get("x-callypso-secret") ?? "";
  if (!secret || got.length !== secret.length || !timingSafeEqual(Buffer.from(got), Buffer.from(secret))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const ws = new URL(req.url).searchParams.get("ws");
  if (!ws || !/^[0-9a-f-]{36}$/.test(ws)) return NextResponse.json({ error: "missing ws" }, { status: 400 });
  const text = await req.text();
  if (text.length > 1_000_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(text); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const type = String(payload.event_type ?? "unknown");
  const dedupe = createHash("sha256").update(`${type}|${payload.email_id ?? ""}|${payload.lead_email ?? ""}|${payload.timestamp ?? ""}|${payload.campaign_id ?? ""}`).digest("hex");
  const sb = getAdminClient();
  const { data, error } = await sb.from("email_events").insert({
    workspace_id: ws, event_type: type, email: typeof payload.lead_email === "string" ? payload.lead_email.toLowerCase() : null,
    occurred_at: typeof payload.timestamp === "string" ? payload.timestamp : new Date().toISOString(), source: "webhook", dedupe_key: dedupe, payload,
  }).select("id").single();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ ok: true, duplicate: true });
    return NextResponse.json({ error: "store failed" }, { status: 500 });
  }
  await enqueue(sb, ws, "instantly.webhook_event", { eventId: data.id }, { priority: 10 });
  return NextResponse.json({ ok: true });
}
