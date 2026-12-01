import type { Doc } from "./util";
import { snippet, firstMatch, parseAmount } from "./util";
import type { Signal } from "./types";
import { detectTechnologies } from "./technology";
import { isRepeatPurchaseCategory } from "./category";

const sig = (s: Partial<Signal> & Pick<Signal, "signal_type" | "status" | "detection_method">, url: string): Signal => ({
  detected_value: null, evidence_snippet: null, evidence_url: url, confidence: 0, ...s,
});

/**
 * Callypso Engage signals. "not_observed" means the analysed page(s) loaded fine and no evidence
 * was found — it does NOT prove absence. "unknown" when the page was thin/unreachable.
 */
export function extractEcommerceSignals(doc: Doc, thin: boolean, category: string | null): Signal[] {
  const out: Signal[] = [];
  const url = doc.url;
  const neg = (type: string): Signal => sig({ signal_type: type, status: thin ? "unknown" : "not_observed", detection_method: "keyword", confidence: thin ? 0 : 0.6 }, url);
  const tech = detectTechnologies(doc);

  // 1. Platform
  const platform = tech.find((t) => t.kind === "ecommerce_platform");
  out.push(platform
    ? sig({ signal_type: "ecommerce_platform", detected_value: platform.name, status: "detected", evidence_snippet: platform.evidence, detection_method: "script_fingerprint", confidence: 0.9 }, url)
    : neg("ecommerce_platform"));

  // 2. Online store
  const storeHit = firstMatch(doc.textLower, [/sepete ekle/, /add to (cart|bag|basket)/, /sepetim/, /\bsepet\b/, /satın al/, /buy now/, /alışverişe başla/])
    ?? firstMatch(doc.htmlLower, [/href="[^"]*\/(checkout|cart|sepet|sepetim|basket)\b/, /class="[^"]*add-to-cart/]);
  const priceHit = firstMatch(doc.text, [/\d[\d.,]*\s?(TL|₺)(?![\p{L}])/u, /₺\s?\d[\d.,]*/, /(\$|€|£)\s?\d[\d.,]*/]);
  if (storeHit || (platform && priceHit)) {
    const src = storeHit && storeHit.re.source.includes("href") ? doc.html : doc.text;
    out.push(sig({ signal_type: "online_store", detected_value: "yes", status: "detected",
      evidence_snippet: storeHit ? snippet(src, storeHit.re) : snippet(doc.text, priceHit!.re),
      detection_method: storeHit ? "keyword" : "regex", confidence: storeHit && priceHit ? 0.9 : 0.75 }, url));
  } else out.push(neg("online_store"));

  // 3. Email capture (newsletter form)
  const $ = doc.$;
  const emailInputs = $('input[type="email"], input[name*="email" i], input[name*="eposta" i], input[placeholder*="e-posta" i], input[placeholder*="email" i]');
  const nlKeyword = firstMatch(doc.textLower, [/bülten/, /e-?bülten/, /newsletter/, /abone ol/, /e-?posta (listemize|adresinizi bırak)/, /kampanyalardan (ilk|haberdar)/, /subscribe/, /sign up for (our )?(emails|newsletter)/, /haberdar ol/]);
  const klaviyo = tech.find((t) => ["Klaviyo", "Mailchimp", "Omnisend"].includes(t.name));
  if ((emailInputs.length && nlKeyword) || (nlKeyword && klaviyo)) {
    out.push(sig({ signal_type: "email_capture", detected_value: klaviyo ? `newsletter (${klaviyo.name})` : "newsletter", status: "detected",
      evidence_snippet: snippet(doc.text, new RegExp(nlKeyword!.re.source, "i")), detection_method: "html_parser", confidence: emailInputs.length ? 0.9 : 0.7 }, url));
  } else if (nlKeyword) {
    out.push(sig({ signal_type: "email_capture", detected_value: "keyword only", status: "requires_review",
      evidence_snippet: snippet(doc.text, new RegExp(nlKeyword.re.source, "i")), detection_method: "keyword", confidence: 0.5 }, url));
  } else if (klaviyo) {
    // popup forms are often injected by JS; script presence alone is not proof
    out.push(sig({ signal_type: "email_capture", detected_value: `${klaviyo.name} script (popup possible)`, status: "requires_review",
      evidence_snippet: klaviyo.evidence, detection_method: "script_fingerprint", confidence: 0.5 }, url));
  } else out.push(neg("email_capture"));

  // 4. Welcome incentive (first order discount)
  const welcome = firstMatch(doc.text, [
    /ilk (siparişe?|siparişinize|alışverişe?|alışverişinize)[^.!]{0,60}(%\s?\d{1,2}|\d{1,2}\s?%|\d+\s?(TL|₺)|indirim|hediye|ücretsiz kargo)/i,
    /(%\s?\d{1,2}|\d{1,2}\s?%)[^.!]{0,40}ilk (sipariş|alışveriş)/i,
    /(üye ol|kaydol|bültene abone ol)[^.!]{0,50}(%\s?\d{1,2}|\d{1,2}\s?%|\d+\s?(TL|₺))\s?indirim/i,
    /(\d{1,2}\s?%|%\s?\d{1,2})\s?off (your )?first (order|purchase)/i,
    /first[- ]order (discount|offer)/i,
    /welcome (discount|offer|code)/i,
  ]);
  if (welcome) out.push(sig({ signal_type: "welcome_incentive", detected_value: welcome.m[0].slice(0, 120), status: "detected", evidence_snippet: snippet(doc.text, welcome.re), detection_method: "regex", confidence: 0.85 }, url));
  else out.push(neg("welcome_incentive"));

  // 5. Free shipping threshold
  out.push(detectFreeShipping(doc, thin));

  // 6. WhatsApp
  const wa = firstMatch(doc.html, [/https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|wa\.link)\/[^\s"'<>]*/i, /whatsapp-(button|widget|chat)/i]);
  out.push(wa
    ? sig({ signal_type: "whatsapp", detected_value: wa.m[0].slice(0, 120), status: "detected", evidence_snippet: snippet(doc.html, wa.re, 40), detection_method: "regex", confidence: 0.95 }, url)
    : neg("whatsapp"));

  // 7. Meta Pixel / 8. Google Ads — presence of a tag does NOT prove active spend
  for (const [type, name] of [["meta_pixel", "Meta Pixel"], ["google_ads", "Google Ads"]] as const) {
    const t = tech.find((x) => x.name === name);
    let value: string | null = null;
    if (t && type === "meta_pixel") value = doc.html.match(/fbq\(\s*['"]init['"]\s*,\s*['"](\d+)['"]/)?.[1] ?? "present";
    if (t && type === "google_ads") value = doc.html.match(/AW-\d{6,}/)?.[0] ?? "present";
    out.push(t ? sig({ signal_type: type, detected_value: value, status: "detected", evidence_snippet: t.evidence, detection_method: "script_fingerprint", confidence: 0.9 }, url)
      : sig({ signal_type: type, status: thin ? "unknown" : "not_observed", detection_method: "script_fingerprint", confidence: thin ? 0 : 0.5 }, url));
  }

  // 9. Product category is added by the caller (validated category).
  // 10. Repeat purchase
  if (category) {
    out.push(sig({ signal_type: "repeat_purchase", detected_value: isRepeatPurchaseCategory(category) ? category : "no", status: isRepeatPurchaseCategory(category) ? "detected" : "not_observed",
      detection_method: "keyword", confidence: 0.7, evidence_snippet: `category=${category}` }, url));
  } else out.push(sig({ signal_type: "repeat_purchase", status: "unknown", detection_method: "keyword", confidence: 0 }, url));

  // 11. Loyalty
  const loyalty = firstMatch(doc.textLower, [/sadakat (program|kart)/, /puan (kazan|biriktir)/, /para ?puan/, /loyalty (program|points)/, /reward points/, /vip (üyelik|club|kulüp)/, /hediye puan/]);
  out.push(loyalty ? sig({ signal_type: "loyalty", detected_value: loyalty.m[0], status: "detected", evidence_snippet: snippet(doc.text, new RegExp(loyalty.re.source, "i")), detection_method: "keyword", confidence: 0.75 }, url) : neg("loyalty"));

  // 12. Subscription
  const sub = firstMatch(doc.textLower, [/abonelik (sistemi|ile|seçeneği|paketi)/, /düzenli (teslimat|sipariş|gönderim)/, /subscribe (&|and) save/, /subscription (box|plan)/, /her ay (kapınıza|adresinize)/, /abone ol(un)? ?ve kazan/]);
  out.push(sub ? sig({ signal_type: "subscription", detected_value: sub.m[0], status: "detected", evidence_snippet: snippet(doc.text, new RegExp(sub.re.source, "i")), detection_method: "keyword", confidence: 0.75 }, url) : neg("subscription"));

  // 13. B2B signals
  const b2b = firstMatch(doc.textLower, [/\büretici(si)?\b/, /\bfabrika(mız|sı)?\b/, /\btoptan\b/, /\bihracat\b/, /\bsanayi\b/, /\bmanufacturer\b/, /\bwholesale\b/, /\bexport\b/, /\bbayilik\b/]);
  out.push(b2b ? sig({ signal_type: "b2b_signals", detected_value: b2b.m[0], status: "detected", evidence_snippet: snippet(doc.text, new RegExp(b2b.re.source, "i")), detection_method: "keyword", confidence: 0.6 }, url) : neg("b2b_signals"));

  return out;
}

export function detectFreeShipping(doc: Doc, thin: boolean): Signal {
  const url = doc.url;
  const patterns = [
    /(\d[\d.,]*)\s?(TL|₺)\s?(ve )?(üzeri|üstü)[^.!\n]{0,40}(ücretsiz|bedava) kargo/i,
    /(ücretsiz|bedava) kargo[^.!\n]{0,40}?(\d[\d.,]*)\s?(TL|₺)\s?(ve )?(üzeri|üstü)/i,
    /₺\s?(\d[\d.,]*)\s?(ve )?(üzeri|üstü)[^.!\n]{0,40}(ücretsiz|bedava) kargo/i,
    /free (shipping|delivery) (on|for) (all )?orders (over|above) (\$|€|£)\s?(\d[\d.,]*)/i,
    /free (shipping|delivery) over (\$|€|£)\s?(\d[\d.,]*)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(doc.text);
    if (!m) continue;
    const numStr = m.slice(1).find((g) => g && /^\d[\d.,]*$/.test(g));
    const amount = numStr ? parseAmount(numStr) : null;
    const currency = /\$/.test(m[0]) ? "USD" : /€/.test(m[0]) ? "EUR" : /£/.test(m[0]) ? "GBP" : "TRY";
    if (amount && amount < 100000) {
      return { signal_type: "free_shipping", detected_value: JSON.stringify({ amount, currency }), status: "detected",
        evidence_snippet: snippet(doc.text, re), evidence_url: url, detection_method: "regex", confidence: 0.9 };
    }
  }
  const generic = /(ücretsiz|bedava) kargo|free shipping/i.exec(doc.text);
  if (generic) {
    // Mentioned but no verifiable threshold: never invent an amount.
    return { signal_type: "free_shipping", detected_value: JSON.stringify({ amount: null, currency: null }), status: "requires_review",
      evidence_snippet: snippet(doc.text, /(ücretsiz|bedava) kargo|free shipping/i), evidence_url: url, detection_method: "regex", confidence: 0.5 };
  }
  return { signal_type: "free_shipping", detected_value: null, status: thin ? "unknown" : "not_observed", evidence_snippet: null, evidence_url: url, detection_method: "regex", confidence: thin ? 0 : 0.5 };
}
