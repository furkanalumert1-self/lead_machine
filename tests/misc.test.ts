import { describe, it, expect } from "vitest";
import { classifyReplyRules, stripQuoted } from "@/lib/replies/classify";
import { autoMap, parseSalutation, parseEmployeeCount } from "@/lib/import/mapping";
import { normalizeRow, dedupeKey } from "@/lib/import/process";
import { parseImportFile, csvSafe } from "@/lib/import/parse";
import { mapCampaign, mapLead, extractVariables, mapAnalytics, interestToStage } from "@/lib/integrations/instantly/mappers";
import { similarity, sampleApprovalRate } from "@/lib/lookalike";
import { breakdown, proposeIcp, type OutcomeRow } from "@/lib/analytics";
import { validateUrlShape, isPrivateIp } from "@/lib/research/ssrf";
import { classifyPersona } from "@/lib/integrations/providers";
import { preservesFacts } from "@/lib/llm";
import { mergeFields } from "@/lib/entities";
import { estimateDiscoveryCost } from "@/lib/costs";

describe("reply classification", () => {
  it("classifies common TR/EN replies", () => {
    expect(classifyReplyRules({ subject: "Otomatik yanıt", body: "Ofis dışındayım, 5 Mayıs'ta döneceğim." }).category).toBe("out_of_office");
    expect(classifyReplyRules({ subject: "", body: "Lütfen beni listeden çıkarın." }).category).toBe("unsubscribe");
    expect(classifyReplyRules({ subject: "", body: "İlgilenmiyoruz, teşekkürler." }).category).toBe("not_interested");
    expect(classifyReplyRules({ subject: "", body: "Fiyat bilgisi alabilir miyim?" }).category).toBe("pricing_request");
    expect(classifyReplyRules({ subject: "", body: "Let's schedule a call next week." }).category).toBe("meeting_request");
    expect(classifyReplyRules({ subject: "", body: "Zaten bir çözüm kullanıyoruz." }).category).toBe("already_using_competitor");
    expect(classifyReplyRules({ subject: "", body: "asdf" }).confidence).toBeLessThan(0.5);
  });
  it("ignores quoted original email", () => {
    expect(stripQuoted("Teşekkürler\n> fiyat teklifi\nOn Mon, X wrote:\nold")).toBe("Teşekkürler");
  });
});

describe("import", () => {
  it("auto-maps Apollo/TR headers", () => {
    const m = autoMap(["First Name", "Last Name", "Email", "Title", "Company", "Website", "# Employees", "Ülke", "Custom X"]);
    expect(m).toMatchObject({ "First Name": "first_name", "Last Name": "last_name", Email: "email", Title: "job_title", Company: "company_name", Website: "website", "# Employees": "employee_count", "Ülke": "country", "Custom X": null });
  });
  it("normalizes rows, keeps custom columns and never guesses salutation", () => {
    const m = autoMap(["Ad Soyad", "E-posta", "Web Sitesi", "Notlar"]);
    const r = normalizeRow({ "Ad Soyad": "Ayşe Yılmaz", "E-posta": "AYSE@Lumea.com.tr", "Web Sitesi": "www.lumea.com.tr", Notlar: "fuar" }, m);
    expect(r.email).toBe("ayse@lumea.com.tr");
    expect(r.domain).toBe("lumea.com.tr");
    expect(r.custom).toEqual({ Notlar: "fuar" });
    expect(r.contact!.salutation).toBe("unknown");
    expect(dedupeKey(r)).toBe("e:ayse@lumea.com.tr");
    expect(parseSalutation("Hanım")).toBe("hanim");
    expect(parseEmployeeCount("11-50")).toBe(31);
  });
  it("parses CSV with ; delimiter and BOM", () => {
    const p = parseImportFile("x.csv", new TextEncoder().encode("﻿Email;Company\na@b.com;B\n").buffer as ArrayBuffer);
    expect(p.headers).toEqual(["Email", "Company"]);
    expect(p.rows[0].Email).toBe("a@b.com");
  });
  it("rejects unsupported types and neutralises CSV formulas", () => {
    expect(() => parseImportFile("x.exe", new ArrayBuffer(1))).toThrow();
    expect(csvSafe("=HYPERLINK()")).toBe("'=HYPERLINK()");
  });
});

describe("instantly mappers", () => {
  it("maps campaign + sequences + variables (case preserved)", () => {
    const { row, steps } = mapCampaign({ id: "c1", name: "TR Kozmetik", status: 2, sequences: [{ steps: [{ type: "email", delay: 2, variants: [{ subject: "{{marka}} hk.", body: "Merhaba {{firstName}}, {{gozlem_1}}<br/>{{Gozlem_2}}" }] }] }] });
    expect(row.status).toBe("paused");
    expect(steps[0].variables).toEqual(["marka", "firstName", "gozlem_1", "Gozlem_2"]);
    expect(row.personalization_variables).toContain("Gozlem_2");
  });
  it("maps lead + preserves payload", () => {
    const m = mapLead({ id: "l1", email: "A@Firma.com", company_name: "Firma A.Ş.", status: -1, lt_interest_status: 2, payload: { marka: "Firma", Custom: 1 } });
    expect(m.domain).toBe("firma.com");
    expect(m.membership.status).toBe("bounced");
    expect(m.membership.interest_status).toBe("meeting_booked");
    expect(m.membership.custom_variables).toEqual({ marka: "Firma", Custom: 1 });
  });
  it("free-mail leads do not create a company domain", () => {
    expect(mapLead({ id: "x", email: "x@gmail.com" }).domain).toBeNull();
  });
  it("unavailable metrics stay null", () => {
    const m = mapAnalytics({ campaign_id: "c", contacted_count: 10 });
    expect(m.contacted_count).toBe(10);
    expect(m.bounced_count).toBeNull();
    expect(m.positive_reply_count).toBeNull();
  });
  it("positive reply is not closed won", () => {
    expect(interestToStage(1)).toBe("interested");
    expect(interestToStage(4)).toBe("closed_won");
    expect(extractVariables("{{ a }} {{b|x}}")).toEqual(["a", "b"]);
  });
});

describe("lookalike / analytics", () => {
  it("similarity explains matches and differences", () => {
    const base = { industry: "machinery", category: "industrial", country: "Turkey", employee_count: 100, business_model: "b2b", technologies: [], keywords: ["cnc"] };
    const r = similarity(base, { ...base, employee_count: 120 });
    expect(r.score).toBeGreaterThan(0.6);
    expect(r.similar.join(" ")).toContain("industry");
    expect(similarity(base, { ...base, category: "food", industry: "food", country: "Germany" }).differences.length).toBeGreaterThan(0);
  });
  it("70% approval gate", () => {
    const res = Array.from({ length: 20 }, (_, i) => ({ verdict: (i < 14 ? "fit" : "not_fit") as "fit" | "not_fit" }));
    expect(sampleApprovalRate(res).canScale).toBe(true);
    expect(sampleApprovalRate(res.map((x, i) => (i < 13 ? x : { verdict: "not_fit" as const }))).canScale).toBe(false);
  });
  it("breakdown flags small samples; ICP proposal warns", () => {
    const rows: OutcomeRow[] = Array.from({ length: 40 }, (_, i) => ({ contacted: true, replied: i % 4 === 0, positive: i % 8 === 0, meeting: i % 16 === 0, won: false, lost: false, bounced: false, dims: { industry: i < 35 ? "cosmetics" : "food" } }));
    const b = breakdown(rows, "industry");
    expect(b.find((x) => x.key === "food")!.small_sample).toBe(true);
    const p = proposeIcp(rows);
    expect(p.basis).toContain("temporary reference");
    expect(p.warnings.length).toBeGreaterThan(0);
  });
});

describe("security & misc", () => {
  it("SSRF guard", () => {
    expect(() => validateUrlShape("http://127.0.0.1/")).toThrow();
    expect(() => validateUrlShape("http://localhost/")).toThrow();
    expect(() => validateUrlShape("file:///etc/passwd")).toThrow();
    expect(() => validateUrlShape("http://user:pw@example.com/")).toThrow();
    expect(() => validateUrlShape("http://example.com:6379/")).toThrow();
    expect(validateUrlShape("https://example.com.tr/").hostname).toBe("example.com.tr");
    expect(isPrivateIp("10.1.2.3")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
  });
  it("persona classification", () => {
    expect(classifyPersona("Genel Müdür", null)).toBe("decision_maker");
    expect(classifyPersona("E-ticaret Müdürü", null)).toBe("internal_champion");
    expect(classifyPersona("Pazarlama Uzmanı", null)).toBe("end_user");
  });
  it("LLM polish must not add facts", () => {
    expect(preservesFacts("750 TL üzeri ücretsiz kargo", "750 TL üzeri ücretsiz kargonuz")).toBe(true);
    expect(preservesFacts("750 TL üzeri ücretsiz kargo", "500 TL üzeri ücretsiz kargo")).toBe(false);
  });
  it("merge never overwrites existing values", () => {
    const p = mergeFields({ industry: "X", country: null, field_sources: {} }, { industry: "Y", country: "TR" }, { source: "csv" });
    expect(p.industry).toBeUndefined();
    expect(p.country).toBe("TR");
    expect((p.field_sources as Record<string, { source: string }>).country.source).toBe("csv");
  });
  it("cost estimate", () => {
    const e = estimateDiscoveryCost({ companies: 250, contactsPerCompany: 2, websiteResearch: true, provider: "apollo", verify: false });
    expect(e.totalUsd).toBeGreaterThan(0);
    expect(e.credits).toBe(500);
  });
});
