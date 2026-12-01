import * as cheerio from "cheerio";

export type Doc = { $: cheerio.CheerioAPI; html: string; htmlLower: string; text: string; textLower: string; url: string };

export function loadDoc(html: string, url: string): Doc {
  const $ = cheerio.load(html);
  const $t = cheerio.load(html);
  $t("script, style, noscript, svg").remove();
  const text = $t("body").text().replace(/\s+/g, " ").trim() || $t.root().text().replace(/\s+/g, " ").trim();
  return { $, html, htmlLower: html.toLowerCase(), text, textLower: text.toLocaleLowerCase("tr"), url };
}

/** ±radius chars around first match, tags stripped, whitespace collapsed. */
export function snippet(source: string, re: RegExp, radius = 90): string | null {
  const m = re.exec(source);
  if (!m) return null;
  const start = Math.max(0, m.index - radius);
  const end = Math.min(source.length, m.index + m[0].length + radius);
  return source.slice(start, end).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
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
