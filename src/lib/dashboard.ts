import type { SupabaseClient } from "@supabase/supabase-js";

export type DashboardSummary = {
  generated_at: string; campaigns_total: number; campaigns_active: number; campaigns_archived: number;
  contacts_total: number; companies_total: number; replies_7d: number; positive_total: number; meetings_total: number; won_total: number;
  review_pending: number; review_ready: number; campaign_ready: number; research_pending: number; research_done: number; research_failed: number;
  personalized: number; imported_contacts: number; transferred: number; recs_new: number; searches_saved: number; searches_awaiting_export: number;
  jobs_pending: number; jobs_failed: number; contacted_sum: number | null; replies_sum: number | null; bounced_sum: number | null; sent_sum: number | null;
  metrics_synced_at: string | null; cost_total: number; cost_apify: number; qualified_total: number; source: "rpc" | "fallback";
};

/** One round trip (dashboard_summary RPC). Falls back to parallel count queries if the performance migration is missing. */
export async function loadDashboardSummary(sb: SupabaseClient, ws: string, product: string | null): Promise<DashboardSummary> {
  const { data, error } = await sb.rpc("dashboard_summary", { p_product: product });
  if (!error && data) return { ...(data as Omit<DashboardSummary, "source">), source: "rpc" };
  const c = async (table: string, f?: (q: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = sb.from(table).select("*", { count: "exact", head: true }).eq("workspace_id", ws);
    if (f) q = f(q);
    return (await q).count ?? 0;
  };
  const week = new Date(Date.now() - 7 * 86400_000).toISOString();
  const POS = ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request", "referral"];
  const [campaigns_total, campaigns_active, campaigns_archived, contacts_total, companies_total, replies_7d, positive_total, meetings_total, won_total,
    review_pending, review_ready, campaign_ready, research_pending, research_done, research_failed, imported_contacts, transferred, recs_new, searches_saved,
    searches_awaiting_export, jobs_pending, jobs_failed, metrics] = await Promise.all([
    c("campaigns"), c("campaigns", (q) => q.in("status", ["active", "running_subsequences"])), c("campaigns", (q) => q.or("status.in.(completed,paused,draft),remote_state.eq.deleted_remotely")),
    c("contacts"), c("companies"), c("replies", (q) => q.gte("received_at", week).eq("is_auto_reply", false)), c("replies", (q) => q.in("current_category", POS)),
    c("sales_opportunities", (q) => q.in("stage", ["meeting_booked", "demo_completed", "proposal_sent", "closed_won"])), c("sales_opportunities", (q) => q.eq("stage", "closed_won")),
    c("review_queue", (q) => q.in("bucket", ["ready_for_approval", "low_confidence", "needs_research"])), c("review_queue", (q) => q.eq("bucket", "ready_for_approval")), c("review_queue", (q) => q.eq("bucket", "approved")),
    c("companies", (q) => q.in("research_status", ["pending", "queued", "in_progress"])), c("companies", (q) => q.eq("research_status", "completed")), c("companies", (q) => q.eq("research_status", "failed")),
    c("contacts", (q) => q.not("source_import_job_id", "is", null)), c("campaign_leads", (q) => q.eq("added_by_app", true)), c("audience_recommendations", (q) => q.eq("status", "suggested")),
    c("apollo_searches", (q) => q.eq("status", "active")), c("apollo_searches", (q) => q.eq("status", "active").eq("workflow_status", "awaiting_leadmash_export")),
    c("jobs", (q) => q.in("status", ["queued", "running"])), c("jobs", (q) => q.in("status", ["failed", "dead"])),
    sb.from("campaign_metrics").select("contacted_count, reply_count, bounced_count, emails_sent_count, metrics_synced_at").eq("workspace_id", ws),
  ]);
  const m = (metrics.data ?? []) as Array<Record<string, number | string | null>>;
  const sum = (k: string) => (m.every((x) => x[k] == null) ? null : m.reduce((a, x) => a + Number(x[k] ?? 0), 0));
  return {
    generated_at: new Date().toISOString(), campaigns_total, campaigns_active, campaigns_archived, contacts_total, companies_total, replies_7d, positive_total, meetings_total, won_total,
    review_pending, review_ready, campaign_ready, research_pending, research_done, research_failed, personalized: 0, imported_contacts, transferred, recs_new, searches_saved,
    searches_awaiting_export, jobs_pending, jobs_failed, contacted_sum: sum("contacted_count"), replies_sum: sum("reply_count"), bounced_sum: sum("bounced_count"), sent_sum: sum("emails_sent_count"),
    metrics_synced_at: (m.map((x) => x.metrics_synced_at as string | null).filter(Boolean).sort().at(-1)) ?? null, cost_total: 0, cost_apify: 0, qualified_total: review_ready + campaign_ready, source: "fallback",
  };
}

export type SeriesRow = { day: string; sent: number; replies: number; positives: number; meetings: number };
export async function loadDashboardSeries(sb: SupabaseClient, days: number, product: string | null): Promise<SeriesRow[] | null> {
  const { data, error } = await sb.rpc("dashboard_series", { p_days: days, p_product: product });
  if (error) return null;
  return (data as SeriesRow[]).map((r) => ({ day: String(r.day), sent: Number(r.sent), replies: Number(r.replies), positives: Number(r.positives), meetings: Number(r.meetings) }));
}
