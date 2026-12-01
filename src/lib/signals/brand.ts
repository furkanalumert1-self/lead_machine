import type { Doc } from "./util";
import { stripLegalSuffix } from "../normalize";
import { fold } from "../text";

/**
 * Brand name = name customers know (not legal title).
 * Compares title, og:site_name, JSON-LD Organization/WebSite name, logo alt, header text.
 */
export function detectBrand(doc: Doc, opts: { legalName?: string | null; domain?: string | null } = {}) {
  const $ = doc.$;
  const candidates: Array<{ source: string; value: string }> = [];
  const push = (source: string, v: string | undefined | null) => {
    const s = cleanBrand(v);
    if (s) candidates.push({ source, value: s });
  };
  push("og:site_name", $('meta[property="og:site_name"]').attr("content"));
  push("application-name", $('meta[name="application-name"]').attr("content"));
  $('script[type="application/ld+json"]').each((_, e) => {
    try {
      const j = JSON.parse($(e).contents().text());
      for (const node of flattenLd(j)) {
        if (["Organization", "Store", "OnlineStore", "WebSite", "Brand", "LocalBusiness", "Corporation"].includes(String(node["@type"]))) {
          push(`jsonld:${node["@type"]}`, node.name as string);
        }
      }
    } catch { /* invalid JSON-LD is common */ }
  });
  $('header img[alt], .logo img[alt], [class*=logo] img[alt], a[class*=logo] img[alt], img[class*=logo][alt]').slice(0, 3).each((_, e) => push("logo_alt", $(e).attr("alt")));
  const title = $("title").first().text();
  for (const part of title.split(/\s[|\-–—:•]\s|\s[|]\s?|\s?[|]\s/)) push("title_part", part);

  const domainStem = opts.domain?.split(".")[0]?.replace(/-/g, " ") ?? null;
  const legalStem = opts.legalName ? fold(stripLegalSuffix(opts.legalName) ?? "") || null : null;

  // Score candidates: agreement across sources + resemblance to domain/legal name
  const scores = new Map<string, { value: string; score: number; sources: Set<string> }>();
  for (const c of candidates) {
    const key = fold(c.value).replace(/[^\p{L}\p{N}]/gu, "");
    if (!key || key.length > 40) continue;
    const e = scores.get(key) ?? { value: c.value, score: 0, sources: new Set<string>() };
    e.sources.add(c.source.split(":")[0]);
    e.score += c.source === "og:site_name" ? 3 : c.source.startsWith("jsonld") ? 3 : c.source === "logo_alt" ? 2 : 1;
    if (domainStem && key.includes(domainStem.replace(/\s/g, ""))) e.score += 2;
    if (domainStem && domainStem.replace(/\s/g, "").includes(key) && key.length >= 3) e.score += 2;
    if (legalStem && legalStem.replace(/\s/g, "").startsWith(key)) e.score += 1;
    if (isGenericTitle(c.value)) e.score -= 4;
    scores.set(key, e);
  }
  const ranked = [...scores.values()].sort((a, b) => b.score - a.score);
  if (!ranked.length || ranked[0].score <= 0) {
    const fallback = legalStem ? titleCase(stripLegalSuffix(opts.legalName)!.split(" ")[0]) : null;
    return { value: fallback, confidence: fallback ? 0.35 : 0, candidates };
  }
  const best = ranked[0];
  const confidence = Math.min(0.95, 0.4 + 0.12 * best.sources.size + 0.05 * best.score);
  return { value: best.value, confidence: Math.round(confidence * 100) / 100, candidates };
}

function flattenLd(j: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(j)) return j.flatMap(flattenLd);
  if (j && typeof j === "object") {
    const o = j as Record<string, unknown>;
    return [o, ...(Array.isArray(o["@graph"]) ? flattenLd(o["@graph"]) : [])];
  }
  return [];
}

const GENERIC = /^(ana ?sayfa|home( ?page)?|anasayfa|welcome|hoş ?geldiniz|online alışveriş|alışveriş|shop|store|online shop|official (site|website)|resmi (web )?site(si)?|e-?ticaret|index)$/i;
function isGenericTitle(s: string) { return GENERIC.test(s.trim()) || s.split(/\s+/).length > 6; }

function cleanBrand(v: string | undefined | null): string | null {
  if (!v) return null;
  const s = v.replace(/\s+/g, " ").replace(/^(logo|site logo)\s*/i, "").replace(/\s*(logo|logosu)$/i, "").trim();
  if (s.length < 2 || s.length > 60) return null;
  return s;
}

function titleCase(s: string) { return s.charAt(0).toLocaleUpperCase("tr") + fold(s.slice(1)); }
