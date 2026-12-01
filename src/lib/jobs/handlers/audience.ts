/**
 * Continuous audience intelligence (Apollo URL workflow):
 *  - audience.weekly: analyse last N days, top segments, propose unused audiences with Apollo URLs
 *  - pool.monitor: when campaign-ready leads < threshold → recommendations + "pull a new LeadMash list" notification
 *  - icp.daily: refresh ICP proposals from outcomes (proposed only; never auto-activated)
 * No lead records are created here.
 */
import { loadOutcomeRows } from "../../outcomes";
import { breakdown } from "../../analytics";
import { campaignBasedFilters } from "../../apollo/suggest";
import { createRecommendation, existingFingerprints, presetAudiences } from "../../apollo/recommendations";
import { enqueue, notify } from "../queue";
import type { JobHandler, JobContext } from "../types";

async function productCountries(ctx: JobContext, productId: string): Promise<string[]> {
  const { data } = await ctx.sb.from("campaigns").select("country").eq("workspace_id", ctx.ws).eq("product_id", productId).not("country", "is", null).limit(200);
  const counts = new Map<string, number>();
  (data ?? []).forEach((c) => counts.set(c.country, (counts.get(c.country) ?? 0) + 1));
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return sorted.length ? sorted.slice(0, 2) : ["Turkey"];
}

export async function generateWeeklyRecommendations(ctx: JobContext, opts: { days?: number; count?: number; source?: "weekly" | "pool_replenishment"; productIds?: string[] } = {}) {
  const days = opts.days ?? 30, count = opts.count ?? 5;
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  let pq = ctx.sb.from("products").select("id, slug, name").eq("workspace_id", ctx.ws).eq("is_active", true);
  if (opts.productIds?.length) pq = pq.in("id", opts.productIds);
  const { data: products } = await pq;
  const summary: Record<string, unknown> = {};
  let created = 0;
  for (const product of products ?? []) {
    const known = await existingFingerprints(ctx.sb, ctx.ws, product.id);
    const rows = await loadOutcomeRows(ctx.sb, ctx.ws, { productId: product.id, contactedSince: since });
    const top = breakdown(rows, "industry").filter((b) => !b.small_sample && b.key !== "unknown").slice(0, 3);
    const countries = await productCountries(ctx, product.id);
    let made = 0;
    // 1) campaign-learned audience (only when there is enough data)
    if (top.length) {
      const learned = campaignBasedFilters(rows, countries[0]);
      if (!learned.needsCountry && !learned.warnings.some((w) => w.includes("yeterli veri yok"))) {
        const id = await createRecommendation(ctx.sb, ctx.ws, {
          productId: product.id, source: opts.source ?? "weekly", known,
          title: `${product.name}: son ${days} günün en başarılı segmentleri`,
          rationale: `Top segmentler: ${top.map((t) => `${t.key} (%${t.positive_rate} olumlu, n=${t.n})`).join("; ")}. ${learned.warnings.join(" ")}`,
          evidence: { top, insights: learned.insights }, filters: learned.filters,
        });
        if (id) made++;
      }
    }
    // 2) not-yet-used preset audiences
    for (const a of presetAudiences(product.slug, countries)) {
      if (made >= count) break;
      const id = await createRecommendation(ctx.sb, ctx.ws, {
        productId: product.id, source: opts.source ?? "weekly", known, title: `${product.name}: ${a.title}`,
        rationale: top.length ? `Daha önce kullanılmamış alt sektör. Mevcut en iyi segment: ${top[0].key} (%${top[0].positive_rate}).` : "Daha önce kullanılmamış alt sektör (henüz yeterli kampanya verisi yok).",
        evidence: { subSector: a.subSector, explain: a.explain }, filters: a.filters,
      });
      if (id) made++;
    }
    created += made;
    summary[product.name] = { topSegments: top.length, recommendations: made };
  }
  return { created, summary };
}

export const weeklyAudience: JobHandler = async (ctx) => {
  const p = ctx.job.payload as { days?: number; count?: number };
  const r = await generateWeeklyRecommendations(ctx, { days: p.days ?? 30, count: p.count ?? 5, source: "weekly" });
  if (r.created) await notify(ctx.sb, ctx.ws, "info", `${r.created} yeni hedef kitle önerisi hazır`, "Lead Discovery → Audience Recommendations sayfasından Apollo URL'lerini inceleyin.");
  return { done: true, result: r };
};

export const poolMonitor: JobHandler = async (ctx) => {
  const { data: rules } = await ctx.sb.from("automation_rules").select("id, product_id, config, enabled").eq("workspace_id", ctx.ws).eq("kind", "replenish_pool").eq("enabled", true);
  const out: Record<string, unknown> = {};
  for (const rule of rules ?? []) {
    const threshold = Number((rule.config as Record<string, unknown>).pool_min ?? 200);
    // only monitor products that are actually in use (has a saved search or reviewed leads)
    const [{ count: used }, { count: searches }] = await Promise.all([
      ctx.sb.from("review_queue").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).eq("product_id", rule.product_id),
      ctx.sb.from("apollo_searches").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).eq("product_id", rule.product_id),
    ]);
    if (!used && !searches) continue;
    const { count } = await ctx.sb.from("review_queue").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).eq("product_id", rule.product_id).in("bucket", ["ready_for_approval", "approved"]);
    const ready = count ?? 0;
    out[rule.product_id] = { ready, threshold };
    if (ready >= threshold) {
      await ctx.sb.from("automation_rules").update({ last_run_at: new Date().toISOString(), last_status: `havuz yeterli (${ready}/${threshold})` }).eq("id", rule.id);
      continue;
    }
    // notify at most once per day per product
    const { data: recent } = await ctx.sb.from("notifications").select("id").eq("workspace_id", ctx.ws).like("title", `Lead havuzu azaldı%${rule.product_id.slice(0, 8)}%`).gte("created_at", new Date(Date.now() - 86400_000).toISOString()).limit(1);
    const r = await generateWeeklyRecommendations(ctx, { count: 3, source: "pool_replenishment", productIds: [rule.product_id] });
    if (!recent?.length) {
      await notify(ctx.sb, ctx.ws, "warn", `Lead havuzu azaldı (${ready}/${threshold}) · ${rule.product_id.slice(0, 8)}`, `${r.created} yeni Apollo URL önerisi hazırlandı. Audience Recommendations'tan URL'i kopyalayıp LeadMash ile yeni liste çekin ve CSV'yi yükleyin.`);
    }
    await ctx.sb.from("automation_rules").update({ last_run_at: new Date().toISOString(), last_status: `havuz düşük (${ready}/${threshold}); ${r.created} öneri` }).eq("id", rule.id);
  }
  return { done: true, result: out };
};

/** Daily ICP intelligence: queue a proposal per product that has campaign data (dedupe in icp.recommend). */
export const icpDaily: JobHandler = async (ctx) => {
  const { data: products } = await ctx.sb.from("products").select("id").eq("workspace_id", ctx.ws).eq("is_active", true);
  let queued = 0;
  for (const p of products ?? []) {
    const { count } = await ctx.sb.from("campaigns").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).eq("product_id", p.id);
    if (!count) continue;
    await enqueue(ctx.sb, ctx.ws, "icp.recommend", { productId: p.id, onlyIfChanged: true }, { dedupeKey: `icp:${p.id}`, priority: 120 });
    queued++;
  }
  return { done: true, result: { queued } };
};
