import { describe, it, expect } from "vitest";
import { gozlem1, gozlem2, buildEngageVariables, altyapi, renderTemplate } from "@/lib/personalization/engine";
import type { Signal } from "@/lib/signals/types";

const s = (signal_type: string, status: Signal["status"], detected_value: string | null = null, confidence = 0.9): Signal =>
  ({ signal_type, status, detected_value, confidence, evidence_snippet: "x", evidence_url: "https://x", detection_method: "regex" });

describe("gozlem_1 rules", () => {
  it("rule 1: no newsletter observed", () => {
    expect(gozlem1([s("email_capture", "not_observed", null, 0.6)]).value).toBe("Sitenizin ana sayfasında ziyaretçilerin e-posta bırakabileceği bir bülten alanı göremedim.");
  });
  it("rule 2: newsletter but no welcome incentive", () => {
    expect(gozlem1([s("email_capture", "detected"), s("welcome_incentive", "not_observed", null, 0.6)]).value).toBe("Sitenizde bülten kaydı olduğunu gördüm ancak ilk siparişe yönelik bir karşılama teşviki gözüme çarpmadı.");
  });
  it("rule 3: welcome incentive", () => {
    expect(gozlem1([s("email_capture", "detected"), s("welcome_incentive", "detected")]).value).toBe("Sitenizde ilk siparişe yönelik bir teşvik sunduğunuzu gördüm.");
  });
  it("never produces a negative claim when research is insufficient", () => {
    const o = gozlem1([s("email_capture", "unknown", null, 0)]);
    expect(o.value).toBeNull();
    expect(o.status).toBe("needs_research");
    const o2 = gozlem1([s("email_capture", "detected"), s("welcome_incentive", "unknown", null, 0)]);
    expect(o2.status).toBe("needs_research");
  });
});

describe("gozlem_2 priority", () => {
  it("1. uses the real free shipping amount", () => {
    expect(gozlem2([s("free_shipping", "detected", JSON.stringify({ amount: 750, currency: "TRY" }))], null).value)
      .toBe("750 TL üzeri ücretsiz kargo uygulamanız, sepet tutarını artırmaya yönelik otomasyonlar için değerlendirilebilir.");
    expect(gozlem2([s("free_shipping", "detected", JSON.stringify({ amount: 1250, currency: "TRY" }))], null).value).toContain("1.250 TL");
  });
  it("never invents an amount when threshold is unverified", () => {
    const o = gozlem2([s("free_shipping", "requires_review", JSON.stringify({ amount: null })), s("whatsapp", "detected")], null);
    expect(o.rule_id).toBe("g2.p3_whatsapp");
  });
  it("2. repeat purchase only for verified repeat categories", () => {
    const sig = [s("repeat_purchase", "detected", "cosmetics"), s("product_category", "detected", "cosmetics")];
    expect(gozlem2(sig, "cosmetics").rule_id).toBe("g2.p2_repeat_purchase");
    expect(gozlem2([s("repeat_purchase", "detected"), s("product_category", "requires_review", "cosmetics", 0.4)], "cosmetics").rule_id).toBe("g2.p5_safe_fallback");
  });
  it("3/4/5 order", () => {
    expect(gozlem2([s("whatsapp", "detected"), s("meta_pixel", "detected")], null).rule_id).toBe("g2.p3_whatsapp");
    expect(gozlem2([s("meta_pixel", "detected")], null).value).toBe("Sitenizde Meta Pixel entegrasyonuna rastladım.");
    expect(gozlem2([], null).value).toBe("Terk edilen sepetler için otomatik hatırlatma gönderilip gönderilmediğini dışarıdan doğrulayamadım.");
  });
  it("produces natural English", () => {
    expect(gozlem2([s("free_shipping", "detected", JSON.stringify({ amount: 50, currency: "USD" }))], null, "en").value).toContain("$50");
  });
});

describe("variables", () => {
  it("altyapi never guesses", () => {
    expect(altyapi([]).value).toBeNull();
    expect(altyapi([s("ecommerce_platform", "detected", "ikas")]).value).toBe("ikas");
  });
  it("builds 4 variables with exact names", () => {
    const vars = buildEngageVariables([s("email_capture", "not_observed", null, 0.6)], { value: "Lumea", confidence: 0.9 }, null);
    expect(vars.map((v) => v.variable_name)).toEqual(["marka", "altyapi", "gozlem_1", "gozlem_2"]);
  });
  it("renders templates and reports missing variables (case-sensitive)", () => {
    const r = renderTemplate("Merhaba {{firstName}}, {{marka}} {{Gozlem_1}} {{x|varsayılan}}", { firstName: "Ali", marka: "Lumea", gozlem_1: "a" });
    expect(r.missing).toEqual(["Gozlem_1"]);
    expect(r.text).toContain("varsayılan");
  });
});
