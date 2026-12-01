/**
 * Synchronization providers. PollingSyncProvider is the active one (Instantly API V2 only).
 * WebhookSyncProvider is defined so webhooks can be enabled later without changing callers.
 */
export const REPLY_OVERLAP_MINUTES = 30;
/** If no successful bounce/unsubscribe poll happened within this window, pushes to Instantly are blocked. */
export const SUPPRESSION_MAX_AGE_MINUTES = 60;

export type PollingResource = {
  jobType: string;
  label: string;
  defaultMinutes: number;
  checkpointScope?: string;   // used for "last successful sync" display + staleness
};

/** Suggested starting intervals (editable; not API limits). */
export const POLLING_RESOURCES: PollingResource[] = [
  { jobType: "instantly.sync_replies", label: "Yeni yanıtlar (Unibox)", defaultMinutes: 5, checkpointScope: "emails:received" },
  { jobType: "instantly.sync_bounces", label: "Bounce ve unsubscribe", defaultMinutes: 5, checkpointScope: "bounces_unsubscribes" },
  { jobType: "instantly.sync_active_leads", label: "Aktif kampanya leadleri", defaultMinutes: 15 },
  { jobType: "instantly.sync_campaigns", label: "Kampanya durumları + yeni kampanyalar", defaultMinutes: 15, checkpointScope: "campaigns" },
  { jobType: "instantly.sync_metrics", label: "Kampanya analytics", defaultMinutes: 30, checkpointScope: "analytics" },
  { jobType: "instantly.reconcile", label: "Geçmiş kampanyalar + tam mutabakat", defaultMinutes: 1440 },
  { jobType: "icp.daily", label: "ICP Intelligence", defaultMinutes: 1440 },
  { jobType: "audience.weekly", label: "Audience Recommendations (haftalık)", defaultMinutes: 10080 },
  { jobType: "pool.monitor", label: "Lead havuzu kontrolü", defaultMinutes: 60 },
];

export interface SyncProvider {
  readonly name: "polling" | "webhook";
  readonly active: boolean;
  /** recurring jobs this provider needs */
  schedules(): PollingResource[];
}

export const PollingSyncProvider: SyncProvider = {
  name: "polling",
  active: true,
  schedules: () => POLLING_RESOURCES,
};

/** Placeholder: requires an Instantly plan with webhooks. Not active. */
export const WebhookSyncProvider: SyncProvider = {
  name: "webhook",
  active: false,
  schedules: () => [],
};

export function activeSyncProvider(): SyncProvider {
  return PollingSyncProvider;
}

/** Start of the incremental window: last success minus overlap; null = full history. */
export function pollingWindowStart(lastSuccess: string | null, overlapMinutes = REPLY_OVERLAP_MINUTES): string | null {
  if (!lastSuccess) return null;
  return new Date(new Date(lastSuccess).getTime() - overlapMinutes * 60_000).toISOString();
}

/** Data is stale when the last success is older than 3 intervals (or never happened). */
export function isStale(lastSuccess: string | null, intervalMinutes: number, now = new Date()): boolean {
  if (!lastSuccess) return true;
  return now.getTime() - new Date(lastSuccess).getTime() > intervalMinutes * 3 * 60_000;
}

/** Next given weekday (0=Sun..6=Sat) at hour:00 UTC strictly after `from`. */
export function nextWeekday(day: number, hourUtc: number, from = new Date()): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hourUtc, 0, 0));
  let add = (day - d.getUTCDay() + 7) % 7;
  if (add === 0 && d <= from) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}
