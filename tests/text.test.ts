import { describe, it, expect } from "vitest";
import { fold } from "@/lib/text";
import { analyzeWebsite } from "@/lib/signals";
import { autoMap } from "@/lib/import/mapping";
import { classifyReplyRules } from "@/lib/replies/classify";

describe("bilingual case folding (regression: Turkish locale turned English 'I' into 'ı')", () => {
  it("folds both languages and keeps length", () => {
    expect(fold("Industry İhracat ISO")).toBe("industry ihracat iso");
    expect(fold("Işık")).toBe("işık");
    expect(fold("İstanbul").length).toBe("İstanbul".length);
  });
  it("English capitalised industrial site is categorised correctly", () => {
    const html = `<html><head><title>Industrial Machinery Manufacturer | Hydraulic Press</title><meta name="description" content="Industrial machinery, CNC machining and hydraulic presses"></head><body><h1>Industrial Equipment</h1><p>We manufacture industrial machinery, conveyor systems and spare parts. Our CNC machining centre exports to 30 countries.</p><p>Industrial hydraulic presses and pumps for the steel industry.</p></body></html>`;
    expect(analyzeWebsite([{ url: "https://x.com", html }], "export").category.value).toBe("industrial");
  });
  it("maps the 'Industry' header and classifies capitalised English replies", () => {
    expect(autoMap(["Industry"])).toEqual({ Industry: "industry" });
    expect(classifyReplyRules({ subject: "", body: "I am Interested, please send more info" }).category).toBe("interested");
  });
});
