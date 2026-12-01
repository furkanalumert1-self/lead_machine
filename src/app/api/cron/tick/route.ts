import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getAdminClient } from "@/lib/supabase/admin";
import { drain, tickScheduler } from "@/lib/jobs/runner";

export const runtime = "nodejs";
export const maxDuration = 60; // Vercel function limit; long jobs checkpoint & continue

/**
 * Vercel Cron entrypoint (vercel.json). Enqueues due schedules and processes jobs for ~50s.
 * A dedicated worker (npm run worker) is recommended for heavy research loads.
 */
export async function GET(req: Request) {
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sb = getAdminClient();
  const sched = await tickScheduler(sb);
  const processed = await drain(sb, `vercel-cron-${Date.now()}`, 50_000, { perJobMs: 40_000, concurrency: 3 });
  return NextResponse.json({ ok: true, ...sched, processed });
}
