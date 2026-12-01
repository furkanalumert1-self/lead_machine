import type { Doc } from "./util";
import { snippet } from "./util";

type Fingerprint = { name: string; kind: "ecommerce_platform" | "analytics" | "ads" | "marketing" | "chat" | "cms"; patterns: RegExp[] };

/** Deterministic script/HTML fingerprints. Order matters for platform precedence. */
export const FINGERPRINTS: Fingerprint[] = [
  { name: "Shopify", kind: "ecommerce_platform", patterns: [/cdn\.shopify\.com/i, /\bShopify\.theme\b/, /myshopify\.com/i, /shopify-section/i] },
  { name: "ikas", kind: "ecommerce_platform", patterns: [/cdn\.myikas\.com/i, /myikas\.com/i, /ikas-storefront/i, /__ikas/i, /"ikas"/i] },
  { name: "Ticimax", kind: "ecommerce_platform", patterns: [/ticimax/i, /static\.ticimax\.cloud/i] },
  { name: "IdeaSoft", kind: "ecommerce_platform", patterns: [/ideasoft/i, /myideasoft\.com/i, /ideacdn\.net/i] },
  { name: "T-Soft", kind: "ecommerce_platform", patterns: [/t-soft\.com\.tr/i, /tsoftstatic/i, /\bT-Soft E-Ticaret\b/i, /tsoft\.com\.tr/i] },
  { name: "Shopier", kind: "ecommerce_platform", patterns: [/shopier\.com/i] },
  { name: "Faprika", kind: "ecommerce_platform", patterns: [/faprika/i] },
  { name: "WooCommerce", kind: "ecommerce_platform", patterns: [/woocommerce/i, /wc-ajax=/i, /\/wp-content\/plugins\/woocommerce/i] },
  { name: "Magento", kind: "ecommerce_platform", patterns: [/Magento_/, /mage\/cookies/i, /\/static\/version\d+\//i, /data-mage-init/i] },
  { name: "PrestaShop", kind: "ecommerce_platform", patterns: [/prestashop/i] },
  { name: "OpenCart", kind: "ecommerce_platform", patterns: [/route=checkout\/cart/i, /catalog\/view\/theme/i] },
  { name: "BigCommerce", kind: "ecommerce_platform", patterns: [/bigcommerce\.com/i, /cdn\d*\.bigcommerce/i] },
  { name: "Wix Stores", kind: "ecommerce_platform", patterns: [/wixstores/i] },
  { name: "Squarespace Commerce", kind: "ecommerce_platform", patterns: [/squarespace-commerce|static1\.squarespace\.com/i] },
  { name: "Wix", kind: "cms", patterns: [/static\.wixstatic\.com|wix\.com\/website/i] },
  { name: "WordPress", kind: "cms", patterns: [/\/wp-content\//i, /\/wp-includes\//i] },
  { name: "Meta Pixel", kind: "ads", patterns: [/connect\.facebook\.net\/[^"']*\/fbevents\.js/i, /fbq\(\s*['"]init['"]/i] },
  { name: "Google Ads", kind: "ads", patterns: [/googleadservices\.com/i, /['"]AW-\d{6,}['"]/, /gtag\([^)]*['"]AW-\d+/i, /gtag\/js\?id=AW-\d+/i] },
  { name: "TikTok Pixel", kind: "ads", patterns: [/analytics\.tiktok\.com/i, /ttq\.load\(/i] },
  { name: "Google Analytics 4", kind: "analytics", patterns: [/['"]G-[A-Z0-9]{6,}['"]/, /gtag\/js\?id=G-/i] },
  { name: "Google Tag Manager", kind: "analytics", patterns: [/googletagmanager\.com\/gtm\.js/i, /GTM-[A-Z0-9]{5,}/] },
  { name: "Hotjar", kind: "analytics", patterns: [/static\.hotjar\.com|hotjar\.com\/c\/hotjar/i] },
  { name: "Klaviyo", kind: "marketing", patterns: [/static\.klaviyo\.com|klaviyo\.com\/onsite/i] },
  { name: "Mailchimp", kind: "marketing", patterns: [/list-manage\.com|chimpstatic\.com/i] },
  { name: "Omnisend", kind: "marketing", patterns: [/omnisnippet|omnisend\.com/i] },
  { name: "Insider", kind: "marketing", patterns: [/useinsider\.com|insider-cdn/i] },
  { name: "Tidio", kind: "chat", patterns: [/code\.tidio\.co/i] },
  { name: "Zendesk", kind: "chat", patterns: [/static\.zdassets\.com/i] },
  { name: "Intercom", kind: "chat", patterns: [/widget\.intercom\.io/i] },
  { name: "Jivochat", kind: "chat", patterns: [/jivosite\.com|code\.jivo/i] },
];

export function detectTechnologies(doc: Doc) {
  const found: Array<{ name: string; kind: Fingerprint["kind"]; evidence: string | null }> = [];
  for (const fp of FINGERPRINTS) {
    for (const p of fp.patterns) {
      if (p.test(doc.html)) {
        found.push({ name: fp.name, kind: fp.kind, evidence: snippet(doc.html, new RegExp(p.source, p.flags.replace("g", "")), 60, false) });
        break;
      }
    }
  }
  // generator meta
  const gen = doc.$('meta[name="generator"]').attr("content");
  if (gen && !found.some((f) => gen.toLowerCase().includes(f.name.toLowerCase()))) {
    found.push({ name: gen.trim().slice(0, 60), kind: "cms", evidence: `<meta name="generator" content="${gen}">` });
  }
  return found;
}
