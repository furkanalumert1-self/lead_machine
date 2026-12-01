import type { SupabaseClient } from "@supabase/supabase-js";
import type { JobRow } from "./queue";

export type JobContext = {
  sb: SupabaseClient;
  job: JobRow;
  ws: string;
  /** epoch ms: handler must checkpoint and return { continue: true } before this */
  deadline: number;
  log: (level: "debug" | "info" | "warn" | "error", msg: string, data?: unknown) => Promise<void>;
};

export type JobResult =
  | { done: true; result?: Record<string, unknown> }
  | { continue: true; delayMs?: number; result?: Record<string, unknown>; payload?: Record<string, unknown> };

export type JobHandler = (ctx: JobContext) => Promise<JobResult>;
