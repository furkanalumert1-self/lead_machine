/**
 * Website research via Apify.
 * Phase "home": homepage only (raw HTML, scripts preserved) — one crawl per unique domain.
 * Phase "second": controlled follow-up (about/shipping/export/... max N pages) or browser crawl for JS-only shells.
 * Long Apify runs never block an HTTP request: the job stores the runId and re-polls.
 */
import { createHash } from "node:crypto";
import { env } from "../../env";
import { ApifyClient, type CrawledPage } from "../../integrations/apify";
import { assertPublicUrl } from "../../research/ssrf";
import { analyzeWebsite, needsSecondPass, type ResearchProfile } from "../../signals";
import { persistAnalysis, personalizeCompany, evaluateCompanyLeads } from "../../pipeline";
import { checkBudget, recordUsage, COST_ESTIMATES } from "../../costs";
import { enqueue, notify } from "../queue";
import type { JobContext, JobHandler } from "../types";
import { NonRetryable } from "./instantly";

type Payload = {
  companyIds: string[];
  productId: string;
  researchJobId?: string;
  phase?: "home" | "second";
  crawler?: "cheerio" | "browser";
  urlsByCompany?: Record<string, string[]>;
  runId?: string;
  freshnessDays?: number;
  maxPagesPerDomain?: number;
  force?: boolean;
  minScore?: number;
};

export const researchWebsites: JobHandler = async (ctx) => {
  const p = ctx.job.payload as Payload;
  if (!env.apifyToken) throw new NonRetryable("Apify integration not connected (APIFY_TOKEN missing)");
  const apify = new ApifyClient(env.apifyToken);
  const phase = p.phase ?? "home";
  const crawler = p.crawler ?? "cheerio";
  const { data: product } = await ctx.sb.from("products").select("id, research_profile").eq("id", p.productId).single();
  if (!product) throw new NonRetryable("product not found");
  const profile = product.research_profile as ResearchProfile;

  // ---- Step 1: start the crawl ----
  if (!p.runId) {
    const { data: companies } = await ctx.sb.from("companies").select("id, domain, website, legal_name, last_researched_at, research_status").in("id", p.companyIds).eq("workspace_id", ctx.ws);
    const freshness = (p.freshnessDays ?? 30) * 86400_000;
    const toCrawl: Array<{ url: string; userData: Record<string, unknown> }> = [];
    const cached: string[] = [];
    for (const c of companies ?? []) {
      if (!c.domain) {
        await ctx.sb.from("companies").update({ research_status: "skipped" }).eq("id", c.id);
        continue;
      }
      if (phase === "home" && !p.force && c.last_researched_at && Date.now() - new Date(c.last_researched_at).getTime() < freshness && c.research_status === "completed") {
        cached.push(c.id);
        continue;
      }
      const urls = phase === "home" ? [c.website?.startsWith("http") ? c.website : `https://${c.domain}/`] : (p.urlsByCompany?.[c.id] ?? []).slice(0, p.maxPagesPerDomain ?? 4);
      for (const url of urls) {
        try {
          await assertPublicUrl(url);
          toCrawl.push({ url, userData: { companyId: c.id, pageType: phase === "home" ? "home" : "followup" } });
        } catch (e) {
          await ctx.log("warn", `SSRF guard blocked ${url}: ${String(e)}`);
          if (phase === "home") await ctx.sb.from("companies").update({ research_status: "failed" }).eq("id", c.id);
        }
      }
      await ctx.sb.from("companies").update({ research_status: "in_progress" }).eq("id", c.id);
    }
    // cache hits: just re-run personalization/scoring
    for (const id of cached) {
      await personalizeCompany(ctx.sb, ctx.ws, id, product);
      await evaluateCompanyLeads(ctx.sb, ctx.ws, id, product.id, { minScore: p.minScore });
    }
    if (!toCrawl.length) return { done: true, result: { cached: cached.length, crawled: 0 } };

    const perPage = crawler === "browser" ? COST_ESTIMATES.apifyPerPageBrowser : COST_ESTIMATES.apifyPerPageCheerio;
    const planned = toCrawl.length * perPage;
    const over = await checkBudget(ctx.sb, ctx.ws, planned, "apify");
    if (over) {
      await notify(ctx.sb, ctx.ws, "warn", "Website research stopped: budget limit", over);
      if (p.researchJobId) await ctx.sb.from("research_jobs").update({ status: "budget_stopped", error: over }).eq("id", p.researchJobId);
      return { done: true, result: { budgetStopped: over } };
    }
    const kind = crawler;
    const actor = kind === "cheerio" ? "apify/cheerio-scraper" : "apify/website-content-crawler";
    const input = kind === "cheerio" ? apify.cheerioInput(toCrawl) : apify.browserInput(toCrawl.map((u) => u.url));
    const run = await apify.startRun(actor, input, { maxTotalChargeUsd: Math.max(0.5, planned * 3), timeoutSecs: 1800 });
    await ctx.log("info", `Apify ${actor} run ${run.id} started for ${toCrawl.length} URLs (est. $${planned.toFixed(4)})`);
    return { continue: true, delayMs: 20_000, payload: { ...p, runId: run.id, actor, requested: toCrawl } };
  }

  // ---- Step 2: poll ----
  const actor = (ctx.job.payload as { actor?: string }).actor ?? "apify/cheerio-scraper";
  const requested = ((ctx.job.payload as { requested?: Array<{ url: string; userData: { companyId: string } }> }).requested) ?? [];
  const run = await apify.getRun(p.runId, Math.min(30, Math.max(0, Math.floor((ctx.deadline - Date.now()) / 1000) - 10)));
  if (!["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(run.status)) {
    return { continue: true, delayMs: 20_000 };
  }
  const collected = await apify.waitAndCollect(p.runId, actor, 60_000);
  await recordUsage(ctx.sb, ctx.ws, {
    provider: "apify", operation: `${actor}:${phase}`, costUsd: collected.costUsd ?? requested.length * COST_ESTIMATES.apifyPerPageCheerio,
    isEstimate: collected.costUsd == null, units: requested.length, researchJobId: p.researchJobId, jobId: ctx.job.id, metadata: { runId: p.runId, status: run.status },
  });

  // group pages by company
  const byCompany = new Map<string, Array<CrawledPage & { pageType: string }>>();
  for (const req of requested) {
    const page = collected.pages.find((pg) => (pg.userData?.companyId === req.userData.companyId && pg.url === req.url) || pg.url === req.url || pg.loadedUrl === req.url);
    const arr = byCompany.get(req.userData.companyId) ?? [];
    arr.push({ ...(page ?? { url: req.url, loadedUrl: null, statusCode: null, html: null, title: null, error: "no result from crawler" }), pageType: (req.userData as { pageType?: string }).pageType ?? "home" });
    byCompany.set(req.userData.companyId, arr);
  }

  const secondPass: Record<string, string[]> = {};
  const browserRetry: string[] = [];
  let researched = 0;
  let qualified = 0;
  for (const [companyId, pages] of byCompany) {
    const { data: company } = await ctx.sb.from("companies").select("domain, legal_name").eq("id", companyId).single();
    // include previously stored homepage when analysing follow-up pages
    const pageInputs = [];
    let lastSnapshotId: string | null = null;
    for (const pg of pages) {
      const snapshotId = await storeSnapshot(ctx, companyId, company?.domain ?? "", pg, actor);
      lastSnapshotId = snapshotId ?? lastSnapshotId;
      if (pg.html) pageInputs.push({ url: pg.loadedUrl ?? pg.url, html: pg.html, pageType: pg.pageType, httpStatus: pg.statusCode ?? 200 });
    }
    if (phase === "second") {
      const { data: home } = await ctx.sb.from("website_snapshots").select("html_storage_path, url, final_url").eq("company_id", companyId).eq("page_type", "home").eq("fetch_status", "ok").order("fetched_at", { ascending: false }).limit(1).maybeSingle();
      if (home?.html_storage_path) {
        const { data: file } = await ctx.sb.storage.from("snapshots").download(home.html_storage_path);
        if (file) pageInputs.unshift({ url: home.final_url ?? home.url, html: await file.text(), pageType: "home", httpStatus: 200 });
      }
    }
    const analysis = analyzeWebsite(pageInputs, profile, { legalName: company?.legal_name, domain: company?.domain });
    if (analysis.pageQuality === "unreachable") {
      // unreachable ≠ low potential: mark incomplete, allow one browser retry
      await ctx.sb.from("companies").update({ research_status: phase === "home" && crawler === "cheerio" ? "incomplete" : "failed", last_researched_at: new Date().toISOString() }).eq("id", companyId);
      if (phase === "home" && crawler === "cheerio") browserRetry.push(companyId);
      continue;
    }
    await persistAnalysis(ctx.sb, ctx.ws, companyId, analysis, lastSnapshotId);
    researched++;
    if (phase === "home" && needsSecondPass(analysis, profile)) {
      if (analysis.pageQuality === "thin" && crawler === "cheerio") browserRetry.push(companyId);
      else if (analysis.followUpUrls.length) secondPass[companyId] = analysis.followUpUrls;
    }
    await personalizeCompany(ctx.sb, ctx.ws, companyId, product);
    const evals = await evaluateCompanyLeads(ctx.sb, ctx.ws, companyId, product.id, { minScore: p.minScore });
    qualified += evals.filter((e) => e.bucket === "ready_for_approval").length;
  }

  if (Object.keys(secondPass).length) {
    await enqueue(ctx.sb, ctx.ws, "research.websites", { ...base(p), companyIds: Object.keys(secondPass), phase: "second", crawler: "cheerio", urlsByCompany: secondPass }, { researchJobId: p.researchJobId, priority: 110 });
  }
  if (browserRetry.length) {
    await enqueue(ctx.sb, ctx.ws, "research.websites", { ...base(p), companyIds: browserRetry, phase: "home", crawler: "browser", force: true }, { researchJobId: p.researchJobId, priority: 120, maxAttempts: 2 });
  }
  if (p.researchJobId) {
    const { data: rj } = await ctx.sb.from("research_jobs").select("companies_researched, qualified_leads, kind").eq("id", p.researchJobId).single();
    await ctx.sb.from("research_jobs").update({
      companies_researched: rj?.kind === "discovery" ? rj.companies_researched : (rj?.companies_researched ?? 0) + researched,
      qualified_leads: (rj?.qualified_leads ?? 0) + qualified,
    }).eq("id", p.researchJobId);
    if (rj?.kind === "website_research") {
      const { count } = await ctx.sb.from("jobs").select("id", { count: "exact", head: true }).eq("research_job_id", p.researchJobId).in("status", ["queued", "running"]);
      if ((count ?? 0) <= 1 && !Object.keys(secondPass).length && !browserRetry.length) await ctx.sb.from("research_jobs").update({ status: "completed", finished_at: new Date().toISOString() }).eq("id", p.researchJobId);
    }
  }
  return { done: true, result: { researched, secondPass: Object.keys(secondPass).length, browserRetry: browserRetry.length, runStatus: run.status } };
};

function base(p: Payload) {
  return { productId: p.productId, researchJobId: p.researchJobId, freshnessDays: p.freshnessDays, maxPagesPerDomain: p.maxPagesPerDomain, minScore: p.minScore };
}

async function storeSnapshot(ctx: JobContext, companyId: string, domain: string, pg: CrawledPage & { pageType: string }, crawler: string) {
  const ok = !!pg.html && (pg.statusCode ?? 200) < 400;
  let path: string | null = null;
  if (pg.html) {
    const hash = createHash("sha256").update(pg.html).digest("hex").slice(0, 16);
    path = `${ctx.ws}/${domain || companyId}/${Date.now()}-${pg.pageType}-${hash}.html`;
    const { error } = await ctx.sb.storage.from("snapshots").upload(path, pg.html, { contentType: "text/html", upsert: true });
    if (error) { await ctx.log("warn", `snapshot upload failed: ${error.message}`); path = null; }
  }
  const text = pg.html ? pg.html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 20000) : null;
  const { data } = await ctx.sb.from("website_snapshots").insert({
    workspace_id: ctx.ws, company_id: companyId, domain: domain || "unknown", url: pg.url, final_url: pg.loadedUrl, page_type: pg.pageType,
    http_status: pg.statusCode, fetch_status: ok ? "ok" : pg.error?.includes("timeout") ? "timeout" : pg.html ? "error" : "unreachable",
    crawler, title: pg.title, html_storage_path: path, html_excerpt: pg.html?.slice(0, 4000) ?? null, text_content: text,
    content_hash: pg.html ? createHash("sha256").update(pg.html).digest("hex") : null, research_job_id: (ctx.job.payload as Payload).researchJobId ?? null,
    expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
  }).select("id").single();
  return data?.id ?? null;
}
