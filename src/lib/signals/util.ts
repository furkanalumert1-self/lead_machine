import * as cheerio from "cheerio";
import { fold } from "../text";

export type Doc = { $: cheerio.CheerioAPI; html: string; htmlLower: string; text: string; textLower: string; url: string };

export function loadDoc(html: string, url: string): Doc {
  const $ = cheerio.load(html);
  const $t = cheerio.load(html);
  $t("script, style, noscript, svg").remove();
  const text = $t("body").text().replace(/\s+/g, " ").trim() || $t.root().text().replace(/\s+/g, " ").trim();
  return { $, html, htmlLower: html.toLowerCase(), text, textLower: fold(text), url };
}

/** ±radius chars around first match, tags stripped, whitespace collapsed. */
export function snippet(source: string, re: RegExp, radius = 90, stripTags = true): string | null {
  const m = re.exec(source);
  if (!m) return null;
  const start = Math.max(0, m.index - radius);
  const end = Math.min(source.length, m.index + m[0].length + radius);
  let out = source.slice(start, end);
  if (stripTags) out = out.replace(/<[^>]+>/g, " ");
  return out.replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Unicode/Turkish-safe whole-word regex (JS \b does not treat ç,ğ,ı,ö,ş,ü as letters). */
export function word(src: string, flags = "iu"): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`, flags);
}

export function firstMatch(source: string, patterns: RegExp[]): { re: RegExp; m: RegExpExecArray } | null {
  for (const re of patterns) {
    const r = new RegExp(re.source, re.flags.replace("g", ""));
    const m = r.exec(source);
    if (m) return { re: r, m };
  }
  return null;
}

/** Parse "1.250,00" / "1,250.00" / "750" into a number. */
export function parseAmount(s: string): number | null {
  let t = s.replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(",", ".");
  const n = Number(t);
  return isFinite(n) && n > 0 ? n : null;
}

export function absUrl(href: string, base: string): string | null {
  try { return new URL(href, base).toString(); } catch { return null; }
}

/**
 * Case-insensitive match on Turkish-lowercased text; snippet is cut from the original text
 * at the same offset (tr lowercasing keeps length for Turkish letters).
 */
export function matchText(doc: Doc, patterns: RegExp[]): { value: string; snippet: string } | null {
  for (const re of patterns) {
    const r = new RegExp(re.source, re.flags.replace("g", "").includes("u") ? re.flags.replace("g", "") : re.flags.replace("g", "") + "u");
    const m = r.exec(doc.textLower);
    if (!m) continue;
    const src = doc.text.length === doc.textLower.length ? doc.text : doc.textLower;
    const start = Math.max(0, m.index - 90);
    const end = Math.min(src.length, m.index + m[0].length + 90);
    return { value: src.slice(m.index, m.index + m[0].length), snippet: src.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 300) };
  }
  return null;
}

/** Snippet for a match found in doc.textLower, cut from the original-case text when offsets align. */
export function snipLower(doc: Doc, re: RegExp): string | null {
  const r = new RegExp(re.source, re.flags.replace("g", ""));
  const m = r.exec(doc.textLower);
  if (!m) return null;
  const src = doc.text.length === doc.textLower.length ? doc.text : doc.textLower;
  return src.slice(Math.max(0, m.index - 90), Math.min(src.length, m.index + m[0].length + 90)).replace(/\s+/g, " ").trim().slice(0, 300);
}
