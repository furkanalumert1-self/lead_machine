import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { InstantlyClient, paginate, isAuthError } from "@/lib/integrations/instantly/client";
import { pollingWindowStart, isStale, nextWeekday, POLLING_RESOURCES, activeSyncProvider, WebhookSyncProvider } from "@/lib/sync/polling";
import { classifyProbe } from "@/lib/jobs/handlers/instantly";
import { computeWorkflow } from "@/lib/apollo/workflow";
import { normalizeEmailStatus } from "@/lib/import/mapping";

// ---- local mock of the Instantly API (no real network) ----
let base = "";
let hits: Record<string, number> = {};
const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  const key = `${req.method} ${url.pathname}`;
  hits[key] = (hits[key] ?? 0) + 1;
  const auth = req.headers.authorization;
  res.setHeader("content-type", "application/json");
  if (auth === "Bearer bad") { res.statusCode = 401; return res.end('{"message":"Invalid API key"}'); }
  if (url.pathname === "/api/v2/campaigns") {
    const after = url.searchParams.get("starting_after");
    const pages: Record<string, unknown> = {
      "": { items: [{ id: "c1", name: "A", status: 1 }, { id: "c2", name: "B", status: 3 }], next_starting_after: "c2" },
      c2: { items: [{ id: "c3", name: "C", status: 2 }], next_starting_after: "c3" },
      c3: { items: [], next_starting_after: null },
    };
    return res.end(JSON.stringify(pages[after ?? ""]));
  }
  if (url.pathname === "/api/v2/emails") {
    // first call rate-limited with Retry-After: 1
    if ((hits[key] ?? 0) === 1) { res.statusCode = 429; res.setHeader("retry-after", "1"); return res.end("{}"); }
    return res.end(JSON.stringify({ items: [{ id: "e1", min: url.searchParams.get("min_timestamp_created"), sort: url.searchParams.get("sort_order") }], next_starting_after: null }));
  }
  if (url.pathname === "/api/v2/leads/list") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => res.end(JSON.stringify({ items: [{ id: "l1", echo: JSON.parse(body) }], next_starting_after: null })));
    return;
  }
  if (url.pathname === "/api/v2/webhooks/event-types") { res.statusCode = 402; return res.end('{"message":"upgrade"}'); }
  if (url.pathname === "/api/v2/campaigns/analytics") { res.statusCode = 403; return res.end('{"message":"scope"}'); }
  res.statusCode = 404; res.end("{}");
});

beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r())); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2`; });
afterAll(() => server.close());

describe("Instantly client against a mock API", () => {
  it("paginates campaigns with the cursor until next_starting_after is empty", async () => {
    const api = new InstantlyClient("k", base);
    const all: string[] = [];
    for await (const page of paginate((c) => api.listCampaigns({ starting_after: c }))) all.push(...page.items.map((i) => i.id));
    expect(all).toEqual(["c1", "c2", "c3"]);
    expect(api.requestCount).toBe(3);
  });
  it("honours 429 Retry-After then succeeds; sends incremental filters", async () => {
    hits = {};
    const api = new InstantlyClient("k", base);
    const t0 = Date.now();
    const r = await api.listEmails({ email_type: "received", min_timestamp_created: "2026-12-01T00:00:00.000Z", sort_order: "desc" });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    expect(api.rateLimited).toBe(1);
    expect((r.items[0] as Record<string, unknown>).min).toBe("2026-12-01T00:00:00.000Z");
    expect((r.items[0] as Record<string, unknown>).sort).toBe("desc");
  }, 15000);
  it("passes bounce/unsubscribe filters to leads/list", async () => {
    const api = new InstantlyClient("k", base);
    const r = await api.listLeads({ filter: "FILTER_VAL_BOUNCED", limit: 100 });
    expect((r.items[0] as Record<string, unknown>).echo).toMatchObject({ filter: "FILTER_VAL_BOUNCED", limit: 100 });
  });
  it("401 is an auth error and is not retried", async () => {
    hits = {};
    const api = new InstantlyClient("bad", base);
    await expect(api.listCampaigns({})).rejects.toSatisfy(isAuthError);
    expect(hits["GET /api/v2/campaigns"]).toBe(1);
  });
  it("probes classify available / forbidden / payment required", async () => {
    const api = new InstantlyClient("k", base);
    expect(classifyProbe((await api.probe("/campaigns?limit=1")).status)).toBe("available");
    expect(classifyProbe((await api.probe("/campaigns/analytics")).status)).toBe("forbidden");
    expect(classifyProbe((await api.probe("/webhooks/event-types")).status)).toBe("payment_required");
    expect(classifyProbe(401)).toBe("unauthorized");
  });
});

describe("polling helpers", () => {
  it("overlap window", () => {
    expect(pollingWindowStart(null)).toBeNull();
    expect(pollingWindowStart("2026-12-01T10:00:00.000Z", 30)).toBe("2026-12-01T09:30:00.000Z");
  });
  it("staleness = 3 missed intervals", () => {
    const now = new Date("2026-12-01T10:00:00Z");
    expect(isStale("2026-12-01T09:50:00Z", 5, now)).toBe(false);
    expect(isStale("2026-12-01T09:40:00Z", 5, now)).toBe(true);
    expect(isStale(null, 5, now)).toBe(true);
  });
  it("weekly schedule lands on next Monday 06:00 UTC", () => {
    expect(nextWeekday(1, 6, new Date("2026-12-01T12:00:00Z")).toISOString()).toBe("2026-12-07T06:00:00.000Z"); // Tue → next Mon
    expect(nextWeekday(1, 6, new Date("2026-12-07T05:00:00Z")).toISOString()).toBe("2026-12-07T06:00:00.000Z");
  });
  it("default intervals match the spec and polling is the only active provider", () => {
    const m = Object.fromEntries(POLLING_RESOURCES.map((r) => [r.jobType, r.defaultMinutes]));
    expect(m).toMatchObject({ "instantly.sync_replies": 5, "instantly.sync_bounces": 5, "instantly.sync_active_leads": 15, "instantly.sync_campaigns": 15, "instantly.sync_metrics": 30, "instantly.reconcile": 1440, "icp.daily": 1440, "audience.weekly": 10080 });
    expect(activeSyncProvider().name).toBe("polling");
    expect(WebhookSyncProvider.active).toBe(false);
  });
});

describe("workflow status & email status", () => {
  const base0 = { hasSearch: true, imports: { total: 0, completed: 0 }, companies: { total: 0, queued: 0, inProgress: 0, researched: 0 }, personalized: 0, reviewed: { total: 0, ready: 0, approved: 0 }, transferred: 0, campaignStatuses: [] as string[] };
  it("walks the states and flags manual steps", () => {
    expect(computeWorkflow(base0)).toMatchObject({ state: "awaiting_leadmash_export", manual: true });
    expect(computeWorkflow({ ...base0, imports: { total: 1, completed: 1 }, companies: { total: 10, queued: 10, inProgress: 0, researched: 0 } }).state).toBe("research_queued");
    expect(computeWorkflow({ ...base0, imports: { total: 1, completed: 1 }, companies: { total: 10, queued: 0, inProgress: 2, researched: 8 } }).state).toBe("research_in_progress");
    expect(computeWorkflow({ ...base0, reviewed: { total: 5, ready: 3, approved: 0 } })).toMatchObject({ state: "ready_for_review", manual: true });
    expect(computeWorkflow({ ...base0, reviewed: { total: 5, ready: 0, approved: 2 } }).state).toBe("campaign_ready");
    expect(computeWorkflow({ ...base0, transferred: 3, campaignStatuses: ["active"] }).state).toBe("campaign_active");
    expect(computeWorkflow({ ...base0, hasSearch: false }).state).toBe("audience_suggested");
  });
  it("likely_to_engage / catch-all are never 'verified'", () => {
    expect(normalizeEmailStatus("Verified")).toBe("verified");
    expect(normalizeEmailStatus("Likely to engage")).toBe("likely_to_engage");
    expect(normalizeEmailStatus("Catch-all")).toBe("catch_all");
    expect(normalizeEmailStatus("Unavailable")).toBe("unverified");
  });
});
