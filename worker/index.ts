/**
 * Standalone background worker (Railway / Render / Fly.io / any VPS / Docker).
 * Runs independently of Vercel and of any Claude Code terminal.
 *
 *   npm run worker
 *
 * Needs: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and integration keys.
 */
import "dotenv/config";
import { hostname } from "node:os";
import { getAdminClient } from "../src/lib/supabase/admin";
import { drain, tickScheduler } from "../src/lib/jobs/runner";

const WORKER_ID = `${hostname()}-${process.pid}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 5000);
const PER_JOB_MS = Number(process.env.WORKER_JOB_BUDGET_MS ?? 5 * 60_000);
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 3);

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

async function main() {
  const sb = getAdminClient();
  console.log(`[worker] ${WORKER_ID} started (concurrency=${CONCURRENCY})`);
  let lastTick = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastTick > 60_000) {
        await tickScheduler(sb);
        lastTick = Date.now();
      }
      const n = await drain(sb, WORKER_ID, PER_JOB_MS + 10_000, { perJobMs: PER_JOB_MS, concurrency: CONCURRENCY });
      if (n) console.log(`[worker] processed ${n} job(s)`);
      else await new Promise((r) => setTimeout(r, POLL_MS));
    } catch (e) {
      console.error("[worker] loop error", e);
      await new Promise((r) => setTimeout(r, POLL_MS * 2));
    }
  }
  console.log("[worker] stopped");
}

main();
