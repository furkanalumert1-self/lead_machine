/**
 * Rule-based personalization (gozlem_1 / gozlem_2 / marka / altyapi).
 * Templates first; LLM may only polish wording (and is validated not to add facts).
 * Never claims something without evidence; never invents free-shipping amounts or platforms.
 */
import type { Signal } from "../signals/types";
import { REPEAT_PURCHASE_PHRASE_TR, REPEAT_PURCHASE_PHRASE_EN } from "../signals/category";

export type Lang = "tr" | "en";
export type Observation = {
  variable_name: string;
  value: string | null;
  rule_id: string;
  evidence_signal_types: string[];
  confidence: number;
  status: "generated" | "needs_research";
  note?: string;
};

const get = (signals: Signal[], t: string) => signals.find((s) => s.signal_type === t);
const isDet = (s?: Signal) => s?.status === "detected";
const isNeg = (s?: Signal) => s?.status === "not_observed";

function formatAmount(amount: number, currency: string, lang: Lang) {
  const n = new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
  if (currency === "TRY") return `${n} TL`;
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : currency + " ";
  return lang === "en" ? `${sym}${n}` : `${n} ${currency === "USD" ? "USD" : currency === "EUR" ? "EUR" : currency}`;
}

/** gozlem_1 — email capture */
export function gozlem1(signals: Signal[], lang: Lang = "tr"): Observation {
  const ec = get(signals, "email_capture");
  const wi = get(signals, "welcome_incentive");
  if (isDet(wi)) {
    return { variable_name: "gozlem_1", rule_id: "g1.rule3_welcome_incentive", evidence_signal_types: ["welcome_incentive"], confidence: Math.min(0.95, wi!.confidence), status: "generated",
      value: lang === "tr" ? "Sitenizde ilk siparişe yönelik bir teşvik sunduğunuzu gördüm." : "I noticed you offer an incentive for first orders on your site." };
  }
  if (isDet(ec) && isNeg(wi)) {
    return { variable_name: "gozlem_1", rule_id: "g1.rule2_newsletter_no_incentive", evidence_signal_types: ["email_capture", "welcome_incentive"], confidence: Math.min(ec!.confidence, wi!.confidence + 0.2), status: "generated",
      value: lang === "tr" ? "Sitenizde bülten kaydı olduğunu gördüm ancak ilk siparişe yönelik bir karşılama teşviki gözüme çarpmadı." : "I saw your site has a newsletter signup, but I didn't notice a welcome incentive for first orders." };
  }
  if (isNeg(ec)) {
    return { variable_name: "gozlem_1", rule_id: "g1.rule1_no_email_capture", evidence_signal_types: ["email_capture"], confidence: ec!.confidence, status: "generated",
      value: lang === "tr" ? "Sitenizin ana sayfasında ziyaretçilerin e-posta bırakabileceği bir bülten alanı göremedim." : "I couldn't see a newsletter area on your homepage where visitors can leave their email." };
  }
  // insufficient research: never produce a negative claim
  return { variable_name: "gozlem_1", rule_id: "g1.insufficient_research", evidence_signal_types: [], confidence: 0, status: "needs_research", value: null,
    note: "email_capture is unknown/requires review — sent to additional research" };
}

/** gozlem_2 — priority-ordered opportunity; must not repeat gozlem_1's topic. */
export function gozlem2(signals: Signal[], category: string | null, lang: Lang = "tr", usedTopics: string[] = []): Observation {
  const fs = get(signals, "free_shipping");
  if (isDet(fs) && fs!.detected_value && !usedTopics.includes("free_shipping")) {
    try {
      const { amount, currency } = JSON.parse(fs!.detected_value);
      if (typeof amount === "number" && amount > 0) {
        const a = formatAmount(amount, currency ?? "TRY", lang);
        return { variable_name: "gozlem_2", rule_id: "g2.p1_free_shipping", evidence_signal_types: ["free_shipping"], confidence: fs!.confidence, status: "generated",
          value: lang === "tr" ? `${a} üzeri ücretsiz kargo uygulamanız, sepet tutarını artırmaya yönelik otomasyonlar için değerlendirilebilir.` : `Your free shipping threshold of ${a} could be leveraged with automations that increase basket size.` };
      }
    } catch { /* malformed -> skip */ }
  }
  const rp = get(signals, "repeat_purchase");
  const catSig = get(signals, "product_category");
  if (isDet(rp) && category && isDet(catSig) && (REPEAT_PURCHASE_PHRASE_TR[category])) {
    return { variable_name: "gozlem_2", rule_id: "g2.p2_repeat_purchase", evidence_signal_types: ["repeat_purchase", "product_category"], confidence: Math.min(rp!.confidence, catSig!.confidence), status: "generated",
      value: lang === "tr" ? `${REPEAT_PURCHASE_PHRASE_TR[category]} için tekrar satın alma hatırlatmaları değerlendirilebilir.` : `Replenishment reminders could work well for ${REPEAT_PURCHASE_PHRASE_EN[category]}.` };
  }
  const wa = get(signals, "whatsapp");
  if (isDet(wa)) {
    return { variable_name: "gozlem_2", rule_id: "g2.p3_whatsapp", evidence_signal_types: ["whatsapp"], confidence: wa!.confidence, status: "generated",
      value: lang === "tr" ? "Sitenizde WhatsApp iletişim kanalını kullandığınızı gördüm." : "I noticed you use WhatsApp as a contact channel on your site." };
  }
  const mp = get(signals, "meta_pixel");
  if (isDet(mp)) {
    // presence only — never claim active ad spend
    return { variable_name: "gozlem_2", rule_id: "g2.p4_meta_pixel", evidence_signal_types: ["meta_pixel"], confidence: mp!.confidence, status: "generated",
      value: lang === "tr" ? "Sitenizde Meta Pixel entegrasyonuna rastladım." : "I came across a Meta Pixel integration on your site." };
  }
  return { variable_name: "gozlem_2", rule_id: "g2.p5_safe_fallback", evidence_signal_types: [], confidence: 0.8, status: "generated",
    value: lang === "tr" ? "Terk edilen sepetler için otomatik hatırlatma gönderilip gönderilmediğini dışarıdan doğrulayamadım." : "I couldn't verify from the outside whether abandoned-cart reminders are being sent." };
}

export function altyapi(signals: Signal[]): Observation {
  const p = get(signals, "ecommerce_platform");
  if (isDet(p) && p!.detected_value) {
    return { variable_name: "altyapi", value: p!.detected_value, rule_id: "altyapi.fingerprint", evidence_signal_types: ["ecommerce_platform"], confidence: p!.confidence, status: "generated" };
  }
  return { variable_name: "altyapi", value: null, rule_id: "altyapi.unknown", evidence_signal_types: [], confidence: 0, status: "needs_research", note: "Platform not identified — never guessed" };
}

export function marka(brand: { value: string | null; confidence: number }): Observation {
  if (brand.value && brand.confidence >= 0.6) return { variable_name: "marka", value: brand.value, rule_id: "marka.consensus", evidence_signal_types: ["brand_name"], confidence: brand.confidence, status: "generated" };
  return { variable_name: "marka", value: brand.value, rule_id: "marka.low_confidence", evidence_signal_types: ["brand_name"], confidence: brand.confidence, status: "needs_research", note: "Low-confidence brand → Review Queue" };
}

/** Builds all Callypso Engage variables. Ensures the two observations cover different topics. */
export function buildEngageVariables(signals: Signal[], brand: { value: string | null; confidence: number }, category: string | null, lang: Lang = "tr"): Observation[] {
  const g1 = gozlem1(signals, lang);
  const used = g1.evidence_signal_types;
  const g2 = gozlem2(signals, category, lang, used);
  return [marka(brand), altyapi(signals), g1, g2];
}

/** OmniExport observations — hypotheses phrased softly; no claim of need/pain without evidence. */
export function buildExportVariables(signals: Signal[], brand: { value: string | null; confidence: number }, lang: Lang = "tr"): Observation[] {
  const obs: Observation[] = [marka(brand)];
  const s = (t: string) => get(signals, t);
  const candidates: Array<[string, string, string, string]> = [
    ["export_countries", "g.export_countries", `Sitenizde ${s("export_countries")?.detected_value?.split(", ").slice(0, 3).join(", ")} gibi pazarlara satış yaptığınızı gördüm.`, `I saw on your site that you sell to markets such as ${s("export_countries")?.detected_value?.split(", ").slice(0, 3).join(", ")}.`],
    ["distributor_recruitment", "g.distributor_page", "Sitenizde bayi/distribütör başvuru sayfanız olduğunu gördüm.", "I noticed your site has a distributor/dealer application page."],
    ["international_fairs", "g.fairs", "Uluslararası fuarlara katıldığınızı sitenizde gördüm.", "I saw on your site that you exhibit at international trade fairs."],
    ["quote_form", "g.quote_form", "Sitenizde teklif talep formu kullandığınızı gördüm.", "I noticed you collect quote requests through a form on your site."],
    ["multilingual_site", "g.multilingual", "Sitenizin birden fazla dilde yayında olduğunu gördüm.", "I noticed your website is available in multiple languages."],
    ["certifications", "g.certs", `Sitenizde ${s("certifications")?.detected_value} belgelerinize yer verdiğinizi gördüm.`, `I saw that you highlight ${s("certifications")?.detected_value} certifications on your site.`],
  ];
  let i = 1;
  for (const [type, rule, tr, en] of candidates) {
    const sig = s(type);
    if (isDet(sig) && i <= 2) {
      obs.push({ variable_name: `gozlem_${i}`, value: lang === "tr" ? tr : en, rule_id: rule, evidence_signal_types: [type], confidence: sig!.confidence, status: "generated" });
      i++;
    }
  }
  while (i <= 2) {
    obs.push({ variable_name: `gozlem_${i}`, value: null, rule_id: "g.insufficient", evidence_signal_types: [], confidence: 0, status: "needs_research" });
    i++;
  }
  return obs;
}

/** Replace {{var}} placeholders for preview; returns missing variables. */
export function renderTemplate(tpl: string, vars: Record<string, string | null | undefined>) {
  const missing: string[] = [];
  const out = tpl.replace(/\{\{\s*([A-Za-z0-9_À-ɏ.\-]+)\s*(?:\|\s*([^}]*))?\}\}/g, (_, name: string, fallback?: string) => {
    const v = vars[name];
    if (v == null || v === "") {
      if (fallback !== undefined) return fallback.trim();
      missing.push(name);
      return `[[${name}]]`;
    }
    return v;
  });
  return { text: out, missing: [...new Set(missing)] };
}
