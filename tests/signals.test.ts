import { describe, it, expect } from "vitest";
import { analyzeWebsite, needsSecondPass } from "@/lib/signals";
import { SHOPIFY_COSMETICS, INDUSTRIAL_EXPORTER, THIN_JS_SHELL, NEWSLETTER_WITH_WELCOME } from "./fixtures/sites";

const get = (r: ReturnType<typeof analyzeWebsite>, t: string) => r.signals.find((s) => s.signal_type === t)!;

describe("ecommerce signal extraction", () => {
  const r = analyzeWebsite([{ url: "https://lumea.com.tr/", html: SHOPIFY_COSMETICS }], "ecommerce", { domain: "lumea.com.tr", legalName: "Lumea Kozmetik San. Tic. Ltd. Şti." });
  it("detects platform from script fingerprint with evidence", () => {
    const p = get(r, "ecommerce_platform");
    expect(p.status).toBe("detected");
    expect(p.detected_value).toBe("Shopify");
    expect(p.detection_method).toBe("script_fingerprint");
    expect(p.evidence_snippet).toContain("cdn.shopify.com");
  });
  it("detects free shipping threshold with exact amount", () => {
    const fs = get(r, "free_shipping");
    expect(fs.status).toBe("detected");
    expect(JSON.parse(fs.detected_value!)).toEqual({ amount: 750, currency: "TRY" });
  });
  it("detects newsletter, whatsapp, pixel, google ads", () => {
    expect(get(r, "email_capture").status).toBe("detected");
    expect(get(r, "welcome_incentive").status).toBe("not_observed");
    expect(get(r, "whatsapp").status).toBe("detected");
    expect(get(r, "meta_pixel").detected_value).toBe("1234567890");
    expect(get(r, "google_ads").detected_value).toBe("AW-987654321");
    expect(get(r, "online_store").status).toBe("detected");
  });
  it("validates category from content and brand from metadata", () => {
    expect(r.category.value).toBe("cosmetics");
    expect(r.category.confidence).toBeGreaterThanOrEqual(0.6);
    expect(get(r, "repeat_purchase").status).toBe("detected");
    expect(r.brand.value).toBe("Lumea");
    expect(r.brand.confidence).toBeGreaterThanOrEqual(0.6);
  });
  it("detects welcome incentive and Ticimax", () => {
    const r2 = analyzeWebsite([{ url: "https://modakent.com/", html: NEWSLETTER_WITH_WELCOME }], "ecommerce");
    expect(get(r2, "welcome_incentive").status).toBe("detected");
    expect(get(r2, "ecommerce_platform").detected_value).toBe("Ticimax");
    expect(r2.category.value).toBe("fashion");
  });
});

describe("thin / unreachable pages", () => {
  it("marks signals unknown (never not_observed) on JS shells and asks for second pass", () => {
    const r = analyzeWebsite([{ url: "https://x.com/", html: THIN_JS_SHELL }], "ecommerce");
    expect(r.pageQuality).toBe("thin");
    expect(get(r, "email_capture").status).toBe("unknown");
    expect(needsSecondPass(r, "ecommerce")).toBe(true);
  });
  it("unreachable returns no signals", () => {
    const r = analyzeWebsite([{ url: "https://x.com/", html: "", httpStatus: 503 }], "ecommerce");
    expect(r.pageQuality).toBe("unreachable");
    expect(r.signals).toHaveLength(0);
  });
});

describe("export (OmniExport) signals", () => {
  const r = analyzeWebsite([{ url: "https://demirtasmakina.com.tr/", html: INDUSTRIAL_EXPORTER }], "export", { domain: "demirtasmakina.com.tr" });
  it("extracts export evidence", () => {
    expect(get(r, "manufacturer").status).toBe("detected");
    expect(get(r, "export_activity").status).toBe("detected");
    expect(get(r, "multilingual_site").status).toBe("detected");
    expect(get(r, "export_countries").detected_value).toContain("Germany");
    expect(get(r, "certifications").detected_value).toContain("ISO 9001");
    expect(get(r, "international_fairs").status).toBe("detected");
    expect(get(r, "quote_form").status).toBe("detected");
    expect(get(r, "export_department").status).toBe("detected");
    expect(get(r, "distributor_recruitment").status).toBe("detected");
  });
  it("never classifies an industrial site as food", () => {
    expect(r.category.value).toBe("industrial");
  });
  it("picks follow-up pages on same host only", () => {
    expect(r.followUpUrls.every((u) => u.startsWith("https://demirtasmakina.com.tr/"))).toBe(true);
    expect(r.followUpUrls.length).toBeGreaterThan(0);
  });
});
