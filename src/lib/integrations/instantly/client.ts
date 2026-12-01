import { fetchJson, throttle, HttpError } from "../http";
import type {
  AddLeadsBody, AddLeadsResponse, InstantlyCampaign, InstantlyCampaignAnalytics,
  InstantlyEmail, InstantlyLead, Paged,
} from "./types";

const BASE = "https://api.instantly.ai/api/v2";

/**
 * Instantly API V2 client.
 * Rate limits (docs): workspace-wide 100 req/s and 6000 req/min; GET /emails is 20 req/min.
 * We stay well below: ~10 req/s general, 1 req / 3.2 s for /emails.
 */
export class InstantlyClient {
  /** Per-instance counters (reported in sync_runs / api_usage). */
  requestCount = 0;
  rateLimited = 0;
  constructor(private apiKey: string, private base: string = BASE) {
    if (!apiKey) throw new Error("INSTANTLY_API_KEY missing");
  }

  /** Raw status check for capability detection (no retries, no side effects — read endpoints only). */
  async probe(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; detail: string }> {
    this.requestCount++;
    try {
      const res = await fetch(this.base + path, { method: init.method ?? "GET", body: init.body ? JSON.stringify(init.body) : undefined, headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" } });
      const text = (await res.text()).slice(0, 200);
      return { status: res.status, detail: res.ok ? "ok" : text };
    } catch (e) {
      return { status: 0, detail: String(e).slice(0, 200) };
    }
  }

  private async req<T>(path: string, init: RequestInit & { query?: Record<string, unknown> } = {}): Promise<T> {
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(init.query ?? {})) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, String(x)));
      else url.searchParams.set(k, String(v));
    }
    await throttle(path.startsWith("/emails") ? "instantly:emails" : "instantly", path.startsWith("/emails") ? 3200 : 100);
    this.requestCount++;
    return fetchJson<T>(url.toString(), {
      method: init.method ?? "GET",
      body: init.body,
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
    }, { onRetry: (st) => { this.requestCount++; if (st === 429) this.rateLimited++; } });
  }

  // ---- campaigns ----
  listCampaigns(p: { limit?: number; starting_after?: string | null } = {}) {
    return this.req<Paged<InstantlyCampaign>>("/campaigns", {
      query: { limit: p.limit ?? 100, starting_after: p.starting_after ?? undefined, include_ai_sales_agent_campaigns: true },
    });
  }
  getCampaign(id: string) {
    return this.req<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}`);
  }
  /** Returns one object per campaign. Pass no ids = all campaigns. */
  campaignAnalytics(ids?: string[]) {
    return this.req<InstantlyCampaignAnalytics[]>("/campaigns/analytics", { query: { ids } });
  }
  /** Overview includes total_interested / total_meeting_booked (not in per-campaign analytics). */
  campaignAnalyticsOverview(id: string) {
    return this.req<Record<string, number>>("/campaigns/analytics/overview", { query: { id } });
  }
  /** Creates a campaign. We always create without activating; activation is a separate explicit action. */
  createCampaign(body: Record<string, unknown>) {
    return this.req<InstantlyCampaign>("/campaigns", { method: "POST", body: JSON.stringify(body) });
  }
  pauseCampaign(id: string) {
    return this.req<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}/pause`, { method: "POST" });
  }
  activateCampaign(id: string) {
    return this.req<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}/activate`, { method: "POST" });
  }

  // ---- leads ----
  listLeads(p: { campaign?: string; limit?: number; starting_after?: string | null; contacts?: string[]; filter?: string }) {
    return this.req<Paged<InstantlyLead>>("/leads/list", {
      method: "POST",
      body: JSON.stringify({ campaign: p.campaign, limit: p.limit ?? 100, starting_after: p.starting_after ?? undefined, contacts: p.contacts, filter: p.filter }),
    });
  }
  addLeads(body: AddLeadsBody) {
    if (body.leads.length > 1000) throw new Error("Instantly accepts max 1000 leads per call");
    return this.req<AddLeadsResponse>("/leads/add", { method: "POST", body: JSON.stringify(body) });
  }

  // ---- emails (Unibox) ----
  listEmails(p: { campaign_id?: string; email_type?: "received" | "sent" | "manual"; starting_after?: string | null; limit?: number; min_timestamp_created?: string; sort_order?: "asc" | "desc" }) {
    return this.req<Paged<InstantlyEmail>>("/emails", {
      query: { limit: p.limit ?? 100, campaign_id: p.campaign_id, email_type: p.email_type, starting_after: p.starting_after ?? undefined, min_timestamp_created: p.min_timestamp_created, sort_order: p.sort_order },
    });
  }

  // ---- webhooks ----
  listWebhookEventTypes() {
    return this.req<{ event_types: Array<{ id: string; label: string; type: string }> }>("/webhooks/event-types");
  }
  createWebhook(body: { target_hook_url: string; event_type: string; name?: string; campaign?: string | null; headers?: Record<string, string> }) {
    return this.req<Record<string, unknown>>("/webhooks", { method: "POST", body: JSON.stringify(body) });
  }
}

/** Iterate all pages of a cursor-paginated endpoint, yielding each page with its cursor (for checkpoints). */
export async function* paginate<T>(
  fetchPage: (cursor: string | null) => Promise<Paged<T>>,
  startCursor: string | null = null,
): AsyncGenerator<{ items: T[]; cursor: string | null; next: string | null }> {
  let cursor = startCursor;
  const seen = new Set<string>();
  for (;;) {
    const page = await fetchPage(cursor);
    const next = page.next_starting_after ?? null;
    yield { items: page.items ?? [], cursor, next };
    if (!next || !page.items?.length || seen.has(next)) return;
    seen.add(next);
    cursor = next;
  }
}

export function isAuthError(e: unknown): e is HttpError {
  return e instanceof HttpError && (e.status === 401 || e.status === 403 || e.status === 402);
}
