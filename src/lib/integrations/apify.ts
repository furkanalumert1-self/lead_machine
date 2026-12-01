/**
 * Apify client. Default actor: apify/cheerio-scraper with a pageFunction that returns the RAW html
 * (scripts preserved — needed for Shopify/ikas/Meta Pixel fingerprints). Escalation for JS-heavy pages:
 * apify/website-content-crawler with crawlerType "playwright:firefox", htmlTransformer "none",
 * and a non-matching removeElementsCssSelector so <script> tags are kept.
 */
import { fetchJson, sleep } from "./http";

const API = "https://api.apify.com/v2";

export type CrawledPage = { url: string; loadedUrl: string | null; statusCode: number | null; html: string | null; title: string | null; error: string | null; userData?: Record<string, unknown> };
export type CrawlRun = { runId: string; status: string; costUsd: number | null; pages: CrawledPage[]; actor: string };

const PAGE_FUNCTION = `async function pageFunction(context) {
  const { $, request, response } = context;
  return {
    url: request.url,
    loadedUrl: request.loadedUrl || request.url,
    statusCode: response && response.statusCode ? response.statusCode : null,
    title: $('title').first().text() || null,
    html: $.html().slice(0, 1500000),
    userData: request.userData || {},
  };
}`;

export class ApifyClient {
  constructor(private token: string) {
    if (!token) throw new Error("APIFY_TOKEN missing");
  }
  private h() { return { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" }; }

  async startRun(actorId: string, input: unknown, o: { maxTotalChargeUsd?: number; timeoutSecs?: number; memoryMb?: number } = {}) {
    const q = new URLSearchParams();
    if (o.maxTotalChargeUsd) q.set("maxTotalChargeUsd", String(o.maxTotalChargeUsd));
    if (o.timeoutSecs) q.set("timeout", String(o.timeoutSecs));
    if (o.memoryMb) q.set("memory", String(o.memoryMb));
    const r = await fetchJson<{ data: { id: string; status: string; defaultDatasetId: string } }>(
      `${API}/acts/${actorId.replace("/", "~")}/runs?${q}`, { method: "POST", headers: this.h(), body: JSON.stringify(input) });
    return r.data;
  }

  async getRun(runId: string, waitForFinish = 0) {
    const r = await fetchJson<{ data: { id: string; status: string; defaultDatasetId: string; usageTotalUsd?: number | null } }>(
      `${API}/actor-runs/${runId}?waitForFinish=${waitForFinish}`, { headers: this.h() });
    return r.data;
  }

  async datasetItems<T>(datasetId: string, offset = 0, limit = 200) {
    return fetchJson<T[]>(`${API}/datasets/${datasetId}/items?clean=true&format=json&offset=${offset}&limit=${limit}`, { headers: this.h() }, { timeoutMs: 120_000 });
  }

  /** Raw-HTML crawl of exact URLs (no link following). */
  cheerioInput(urls: Array<{ url: string; userData?: Record<string, unknown> }>) {
    return {
      startUrls: urls.map((u) => ({ url: u.url, userData: u.userData ?? {} })),
      pageFunction: PAGE_FUNCTION,
      maxPagesPerCrawl: urls.length,
      maxCrawlingDepth: 0,
      maxRequestRetries: 1,
      pageLoadTimeoutSecs: 30,
      maxConcurrency: 20,
      proxyConfiguration: { useApifyProxy: true },
      ignoreSslErrors: true,
    };
  }

  /** Browser crawl for JS-rendered pages; keeps scripts. */
  browserInput(urls: string[]) {
    return {
      startUrls: urls.map((url) => ({ url })),
      crawlerType: "playwright:firefox",
      maxCrawlDepth: 0,
      maxCrawlPages: urls.length,
      htmlTransformer: "none",
      removeElementsCssSelector: "dummy_keep_everything",
      saveHtml: true,
      dynamicContentWaitSecs: 5,
      proxyConfiguration: { useApifyProxy: true },
    };
  }

  /** Runs actor, polls until finished (bounded), returns pages + final cost. */
  async crawl(kind: "cheerio" | "browser", urls: Array<{ url: string; userData?: Record<string, unknown> }>, o: { maxTotalChargeUsd?: number; maxWaitMs?: number } = {}): Promise<CrawlRun> {
    const actor = kind === "cheerio" ? "apify/cheerio-scraper" : "apify/website-content-crawler";
    const input = kind === "cheerio" ? this.cheerioInput(urls) : this.browserInput(urls.map((u) => u.url));
    const run = await this.startRun(actor, input, { maxTotalChargeUsd: o.maxTotalChargeUsd, timeoutSecs: 900 });
    const res = await this.waitAndCollect(run.id, actor, o.maxWaitMs ?? 10 * 60_000);
    return res;
  }

  async waitAndCollect(runId: string, actor: string, maxWaitMs: number): Promise<CrawlRun> {
    const deadline = Date.now() + maxWaitMs;
    let run = await this.getRun(runId, 60);
    while (!["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(run.status)) {
      if (Date.now() > deadline) return { runId, status: run.status, costUsd: null, pages: [], actor };
      run = await this.getRun(runId, 60);
    }
    const items: Array<Record<string, unknown>> = [];
    for (let off = 0; ; off += 200) {
      const page = await this.datasetItems<Record<string, unknown>>(run.defaultDatasetId, off, 200);
      items.push(...page);
      if (page.length < 200) break;
    }
    await sleep(5000); // docs: final cost figures settle shortly after finish
    const final = await this.getRun(runId).catch(() => run);
    return {
      runId, actor, status: run.status, costUsd: final.usageTotalUsd ?? null,
      pages: items.map((it) => ({
        url: String(it.url ?? ""),
        loadedUrl: (it.loadedUrl as string) ?? ((it.crawl as Record<string, unknown>)?.loadedUrl as string) ?? null,
        statusCode: (it.statusCode as number) ?? ((it.crawl as Record<string, unknown>)?.httpStatusCode as number) ?? null,
        html: (it.html as string) ?? null,
        title: (it.title as string) ?? ((it.metadata as Record<string, unknown>)?.title as string) ?? null,
        error: (it["#error"] as string) ?? null,
        userData: (it.userData as Record<string, unknown>) ?? undefined,
      })),
    };
  }
}
