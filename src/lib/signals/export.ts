import type { Doc } from "./util";
import { snippet, firstMatch, matchText, word } from "./util";
import type { Signal } from "./types";

const COUNTRIES = [
  // EN + TR names; matched on whole words
  ["Germany", "Almanya"], ["France", "Fransa"], ["Italy", "İtalya"], ["Spain", "İspanya"], ["United Kingdom", "İngiltere"],
  ["Netherlands", "Hollanda"], ["Poland", "Polonya"], ["Romania", "Romanya"], ["Bulgaria", "Bulgaristan"], ["Greece", "Yunanistan"],
  ["Russia", "Rusya"], ["Ukraine", "Ukrayna"], ["Azerbaijan", "Azerbaycan"], ["Georgia", "Gürcistan"], ["Kazakhstan", "Kazakistan"],
  ["Uzbekistan", "Özbekistan"], ["Iraq", "Irak"], ["Iran", "İran"], ["Saudi Arabia", "Suudi Arabistan"], ["United Arab Emirates", "Birleşik Arap Emirlikleri"],
  ["Qatar", "Katar"], ["Egypt", "Mısır"], ["Algeria", "Cezayir"], ["Morocco", "Fas"], ["Libya", "Libya"], ["Tunisia", "Tunus"],
  ["Nigeria", "Nijerya"], ["South Africa", "Güney Afrika"], ["USA", "ABD"], ["United States", "Amerika"], ["Canada", "Kanada"],
  ["Mexico", "Meksika"], ["Brazil", "Brezilya"], ["China", "Çin"], ["India", "Hindistan"], ["Pakistan", "Pakistan"],
  ["Israel", "İsrail"], ["Jordan", "Ürdün"], ["Lebanon", "Lübnan"], ["Turkmenistan", "Türkmenistan"], ["Serbia", "Sırbistan"],
  ["Hungary", "Macaristan"], ["Czech Republic", "Çekya"], ["Austria", "Avusturya"], ["Belgium", "Belçika"], ["Sweden", "İsveç"],
];

const CERTS = [/ISO\s?9001/i, /ISO\s?14001/i, /ISO\s?45001/i, /ISO\s?22000/i, /ISO\s?13485/i, /\bCE (marking|belgesi|certificate|işareti)\b/i, /\bTSE\b/, /\bHALAL\b|helal sertifika/i, /\bFDA\b/, /\bGMP\b/, /\bBRC(GS)?\b/, /\bIFS\b/, /\bFSSC\s?22000\b/i, /\bKOSHER\b/i, /\bUL (listed|certified)\b/i, /\bEAC\b/, /\bGOST\b/i];

const s = (p: Partial<Signal> & Pick<Signal, "signal_type" | "status" | "detection_method">, url: string): Signal =>
  ({ detected_value: null, evidence_snippet: null, evidence_url: url, confidence: 0, ...p });

/**
 * OmniExport signals. Everything here is an observation, not a need: "distributor recruitment"
 * means a page/phrase exists, never that the company is struggling or actively searching.
 */
export function extractExportSignals(doc: Doc, thin: boolean): Signal[] {
  const url = doc.url;
  const t = doc.text;
  const tl = doc.textLower;
  const $ = doc.$;
  const out: Signal[] = [];
  const neg = (type: string, conf = 0.5) => s({ signal_type: type, status: thin ? "unknown" : "not_observed", detection_method: "keyword", confidence: thin ? 0 : conf }, url);
  const kw = (type: string, patterns: RegExp[], conf: number, method: Signal["detection_method"] = "keyword") => {
    const hit = matchText(doc, patterns);
    out.push(hit ? s({ signal_type: type, detected_value: hit.value.slice(0, 120), status: "detected", evidence_snippet: hit.snippet, detection_method: method, confidence: conf }, url) : neg(type));
  };

  kw("manufacturer", [word("üretici(si|siyiz|yiz)?|üretim tesis\\p{L}*|fabrika\\p{L}*|imalat(çı|çısı)?|üretiyoruz"), /\b(manufacturer|manufacturing facility|our factory|production facility|we manufacture|produced in our)\b/i], 0.75);
  kw("export_activity", [/\d+\s?(\+\s?)?(farklı )?ülkeye ihracat/i, /ihracat (yapıyoruz|yapmaktayız|gerçekleştir)/i, /(export(ing)?|exports?) to (over |more than )?\d+\s?(countries|ülke)/i, /\bexport(s|ing)? (to|in) (europe|middle east|africa|asia|america)/i, /\d+\s?(countries|ülke)(de|ye)? (satış|ihracat|export)/i, /dünyanın \d+ ülkesine/i], 0.85, "regex");

  // multilingual: hreflang, lang switcher links
  const hreflangs = $('link[rel="alternate"][hreflang]').map((_, e) => $(e).attr("hreflang")).get().filter((x) => x && x !== "x-default");
  const langLinks = $("a[href]").map((_, e) => $(e).attr("href")).get().filter((h) => /^\/(en|de|fr|ru|ar|es|it)(\/|$)|[?&]lang=(en|de|fr|ru|ar)|\/\/(en|de|ru|ar)\./i.test(h ?? ""));
  const htmlLang = $("html").attr("lang") ?? null;
  const langs = [...new Set([...hreflangs.map((h) => h!.slice(0, 2).toLowerCase()), ...langLinks.map((h) => (h!.match(/(en|de|fr|ru|ar|es|it)/i)?.[1] ?? "").toLowerCase())].filter(Boolean))];
  if (langs.length >= 1 || (htmlLang && !htmlLang.toLowerCase().startsWith("tr"))) {
    out.push(s({ signal_type: "multilingual_site", detected_value: [htmlLang, ...langs].filter(Boolean).join(","), status: "detected",
      evidence_snippet: hreflangs.length ? `hreflang: ${hreflangs.join(", ")}` : `language links: ${langLinks.slice(0, 4).join(", ")}`, detection_method: "html_parser", confidence: hreflangs.length ? 0.9 : 0.7 }, url));
  } else out.push(neg("multilingual_site"));

  // countries mentioned near export context
  const countries: string[] = [];
  for (const [en, tr] of COUNTRIES) {
    if (new RegExp(`\\b${en}\\b`).test(t) || new RegExp(`(^|[^\\p{L}])${tr}(?![\\p{L}])`, "u").test(t)) countries.push(en);
  }
  const exportCtx = /(ihracat|export|ülke|countries|distribut|bayi|dealer)/i.test(t);
  out.push(countries.length >= 2 && exportCtx
    ? s({ signal_type: "export_countries", detected_value: countries.slice(0, 25).join(", "), status: "detected", evidence_snippet: `Countries mentioned: ${countries.slice(0, 10).join(", ")}`, detection_method: "keyword", confidence: countries.length >= 4 ? 0.75 : 0.55 }, url)
    : neg("export_countries", 0.4));

  kw("distributor_network", [/(yetkili )?bayi(lerimiz|ağı|ağımız|lerimizi)/i, /distribütör(lerimiz|lük ağı)?/i, /\b(our )?(distributors|dealers|dealer network|distribution network|representatives)\b/i, /bayi bul|find a (dealer|distributor)/i], 0.75);
  const appHit = firstMatch(tl, [/(bayi|distribütör)(lük)? (başvuru|ol)/i, /become (a|our) (distributor|dealer|partner|reseller)/i, /(distributor|dealer) (application|inquiry|enquiry)/i, /(we are|we're) (looking for|seeking) (new )?(distributors|dealers|partners)/i]);
  const appLink = $("a[href]").filter((_, e) => /(bayi|distrib|dealer|partner|reseller)[^/]*(basvuru|application|become|ol)/i.test(($(e).attr("href") ?? "") + " " + $(e).text())).first().attr("href");
  out.push(appHit || appLink
    ? s({ signal_type: "distributor_recruitment", detected_value: appHit?.m[0] ?? appLink ?? null, status: "detected", evidence_snippet: appHit ? snippet(tl, appHit.re) : `link: ${appLink}`, detection_method: appHit ? "keyword" : "html_parser", confidence: 0.75 }, url)
    : neg("distributor_recruitment", 0.4));

  kw("international_fairs", [/(?<![\p{L}])fuar\p{L}*[^.]{0,60}(katıl|stand|hol|salon)/iu, /\b(exhibition|trade fair|trade show|expo)\b[^.]{0,60}(booth|stand|hall|visit us|join us)/i, /\b(hannover messe|automechanika|interpack|anuga|sial|gulfood|big 5|win eurasia|mosbuild|batimat|bauma|cosmoprof|beautyworld)\b/i], 0.75);

  const certs = CERTS.map((re) => t.match(re)?.[0]).filter(Boolean) as string[];
  out.push(certs.length
    ? s({ signal_type: "certifications", detected_value: [...new Set(certs)].join(", "), status: "detected", evidence_snippet: snippet(t, CERTS.find((re) => re.test(t))!), detection_method: "regex", confidence: 0.85 }, url)
    : neg("certifications", 0.4));

  kw("sample_request", [/numune (talep|iste|gönder)/i, /(request|ask for) (a )?(free )?sample/i, /sample request/i], 0.8);
  const formQuote = $("form").filter((_, f) => /teklif|quote|rfq|inquiry|enquiry/i.test($(f).text() + ($(f).attr("action") ?? ""))).length > 0;
  const qHit = firstMatch(tl, [/teklif (iste|al|formu|talep)/i, /(request|get) (a )?quote/i, /\bRFQ\b/, /price inquiry|request for quotation/i]);
  out.push(qHit || formQuote
    ? s({ signal_type: "quote_form", detected_value: qHit?.m[0] ?? "form", status: "detected", evidence_snippet: qHit ? snippet(tl, qHit.re) : "quote/inquiry <form> present", detection_method: formQuote ? "html_parser" : "keyword", confidence: formQuote ? 0.85 : 0.7 }, url)
    : neg("quote_form"));
  kw("export_department", [/(ihracat|dış ticaret) (departmanı|müdürü|sorumlusu|birimi|ekibi)/i, /export (department|manager|sales team|sales manager)/i, /international sales/i, /foreign trade (department|manager)/i], 0.8);

  // products & sectors served: capture headings in product nav (for personalization / LLM summarization later)
  const productNames = $("nav a, [class*=product] a, [class*=urun] a, [class*=category] a").map((_, e) => $(e).text().trim()).get().filter((x) => x.length > 2 && x.length < 50);
  const uniqProducts = [...new Set(productNames)].slice(0, 15);
  out.push(uniqProducts.length
    ? s({ signal_type: "products", detected_value: uniqProducts.join(" | "), status: "requires_review", evidence_snippet: uniqProducts.slice(0, 6).join(", "), detection_method: "html_parser", confidence: 0.5 }, url)
    : neg("products", 0.3));
  const sectors = firstMatch(tl, [/(sektörler|hizmet verdiğimiz sektörler|industries (we )?serve|sectors)[^.]{0,200}/i]);
  out.push(sectors ? s({ signal_type: "sectors_served", detected_value: sectors.m[0].slice(0, 200), status: "requires_review", evidence_snippet: snippet(tl, sectors.re), detection_method: "keyword", confidence: 0.5 }, url) : neg("sectors_served", 0.3));
  return out;
}
