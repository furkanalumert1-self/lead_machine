import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { buildApolloUrl, parseApolloUrl, canonicalize, assertValidApolloUrl, encodeValue, diffFilters, audienceFingerprint } from "@/lib/apollo/url";
import { applyTurkeyDefaults, applyGlobalDefaults, presetFilters, adjustSearch, apolloSuitability, withTurkishTitles, isTurkey } from "@/lib/apollo/presets";
import { ruleBasedSuggestion, campaignBasedFilters, referenceCompanyFilters, detectCountry } from "@/lib/apollo/suggest";
import { ApolloFiltersSchema } from "@/lib/apollo/schema";
import type { OutcomeRow } from "@/lib/analytics";

const P = "https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false";

describe("encoding rules", () => {
  it("spaces → %20, commas → %2C, Turkish chars → UTF-8, no double encoding", () => {
    expect(encodeValue("Export Manager")).toBe("Export%20Manager");
    expect(encodeValue("11,20")).toBe("11%2C20");
    expect(encodeValue("Türkiye")).toBe("T%C3%BCrkiye");
    expect(encodeValue("İhracat Müdürü")).toBe("%C4%B0hracat%20M%C3%BCd%C3%BCr%C3%BC");
    expect(encodeValue("Dış Ticaret")).toBe("D%C4%B1%C5%9F%20Ticaret");
    expect(encodeValue("T%C3%BCrkiye")).toBe("T%C3%BCrkiye"); // already encoded → not %25C3
  });
});

describe("Türkiye — six rules", () => {
  const { filters } = applyTurkeyDefaults({ personTitles: ["Export Manager", "General Manager"], qOrganizationKeywordTags: ["machinery", "Makine", "İmalat"] });
  const url = buildApolloUrl(filters);
  it("regression URL (doc parameter order, insertion order kept)", () => {
    expect(url).toBe(
      P +
      "&personTitles[]=Export%20Manager&personTitles[]=General%20Manager&personTitles[]=%C4%B0hracat%20M%C3%BCd%C3%BCr%C3%BC&personTitles[]=Genel%20M%C3%BCd%C3%BCr" +
      "&personLocations[]=Turkey" +
      "&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100" +
      "&qOrganizationKeywordTags[]=machinery&qOrganizationKeywordTags[]=Makine&qOrganizationKeywordTags[]=%C4%B0malat" +
      "&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name" +
      "&contactEmailStatusV2[]=verified&contactEmailStatusV2[]=likely_to_engage",
    );
    assertValidApolloUrl(url);
  });
  it("rule 1 location Turkey, rule 5 no catch-all exclusion, rule 6 ranges 11–100", () => {
    expect(filters.personLocations).toEqual(["Turkey"]);
    expect(url).not.toContain("contactEmailExcludeCatchAll");
    expect(filters.organizationNumEmployeesRanges).toEqual(["11,20", "21,50", "51,100"]);
    expect(isTurkey(filters)).toBe(true);
  });
  it("rule 2 bilingual titles", () => {
    expect(withTurkishTitles(["Founder", "Ecommerce Manager"])).toEqual(["Founder", "Ecommerce Manager", "Kurucu", "E-Ticaret Müdürü"]);
  });
  it("expansion suggests the 'Türkiye' spelling as a separate version", () => {
    const r = adjustSearch(filters, 20);
    const alt = r.suggestions.find((s) => s.id === "tr_spelling")!;
    expect(buildApolloUrl(alt.filters)).toContain("personLocations[]=Turkey&personLocations[]=T%C3%BCrkiye");
  });
});

describe("global markets", () => {
  const cases: Array<[string, string, string[]]> = [
    ["Netherlands", "Netherlands", ["ecommerce"]],
    ["Germany", "Germany", ["machinery"]],
    ["United Kingdom", "United%20Kingdom", ["fashion"]],
    ["United States", "United%20States", ["consumer goods"]],
  ];
  for (const [country, enc, kw] of cases) {
    it(`${country}: English titles, verified only, exclude catch-all`, () => {
      const { filters } = applyGlobalDefaults({ personLocations: [country], personTitles: ["Founder", "Marketing Manager"], qOrganizationKeywordTags: kw, organizationNumEmployeesRanges: ["11,20", "21,50"] });
      const url = buildApolloUrl(filters);
      expect(url).toBe(
        P + `&personTitles[]=Founder&personTitles[]=Marketing%20Manager&personLocations[]=${enc}` +
        "&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50" +
        kw.map((k) => `&qOrganizationKeywordTags[]=${encodeValue(k)}`).join("") +
        "&includedOrganizationKeywordFields[]=tags&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true",
      );
      expect(url).not.toMatch(/Kurucu|Pazarlama/);
      assertValidApolloUrl(url);
    });
  }
});

describe("generator invariants", () => {
  it("is deterministic, dedupes (case-insensitive), drops empties; same audience → same fingerprint in any order", () => {
    const a = buildApolloUrl({ personLocations: ["Germany"], personTitles: ["CEO", "Founder", "founder", " "], personSeniorities: ["owner", "c_suite", "owner"] });
    const b = buildApolloUrl({ personTitles: ["CEO", "Founder"], personSeniorities: ["owner", "c_suite"], personLocations: ["Germany", "Germany"] });
    expect(a).toBe(b);
    expect(a.match(/personTitles/g)).toHaveLength(2);
    expect(audienceFingerprint(canonicalize({ personTitles: ["CEO", "Founder"] }), null)).toBe(audienceFingerprint(canonicalize({ personTitles: ["Founder", "CEO"] }), null));
  });
  it("Turkish city names use English spelling; open employee bucket is 10001,1000000", () => {
    expect(buildApolloUrl({ personLocations: ["İstanbul, Turkey", "İzmir, Türkiye"] })).toContain("personLocations[]=Istanbul%2C%20Turkey&personLocations[]=Izmir%2C%20Turkey");
    expect(buildApolloUrl({ organizationNumEmployeesRanges: ["10001"] })).toContain("organizationNumEmployeesRanges[]=10001%2C1000000");
  });
  it("company search never carries people-only filters and has no people sort", () => {
    const url = buildApolloUrl({ searchType: "companies", organizationLocations: ["Turkey"], personTitles: ["CEO"], contactEmailStatusV2: ["verified"], contactEmailExcludeCatchAll: true, qOrganizationKeywordTags: ["Tekstil"] });
    expect(url).toBe("https://app.apollo.io/#/companies?page=1&organizationLocations[]=Turkey&qOrganizationKeywordTags[]=Tekstil");
    assertValidApolloUrl(url);
  });
  it("revenue and technologies", () => {
    const url = buildApolloUrl({ personLocations: ["Netherlands"], currentlyUsingAnyOfTechnologyUids: ["shopify"], revenueMin: 1000000, revenueMax: 50000000 });
    expect(url).toContain("&currentlyUsingAnyOfTechnologyUids[]=shopify&revenueRange[min]=1000000&revenueRange[max]=50000000");
    expect(url.indexOf("revenueRange")).toBeLessThan(url.length);
  });
  it("rejects invalid values", () => {
    expect(ApolloFiltersSchema.safeParse({ personSeniorities: ["boss"] }).success).toBe(false);
    expect(ApolloFiltersSchema.safeParse({ organizationNumEmployeesRanges: ["10,30"] }).success).toBe(false);
    expect(ApolloFiltersSchema.safeParse({ currentlyUsingAnyOfTechnologyUids: ["ikas platform"] }).success).toBe(false);
    expect(ApolloFiltersSchema.safeParse({ revenueMin: 10, revenueMax: 5 }).success).toBe(false);
  });
  it("validator catches whitespace, double encoding and unsupported params", () => {
    expect(() => assertValidApolloUrl(P + "&personTitles[]=Export Manager")).toThrow();
    expect(() => assertValidApolloUrl(P + "&personTitles[]=T%25C3%25BC")).toThrow();
    expect(() => assertValidApolloUrl(P + "&foo[]=bar")).toThrow();
  });
  it("round-trips through the parser", () => {
    const { filters } = applyTurkeyDefaults({ personTitles: ["Founder"], qOrganizationKeywordTags: ["Dış Ticaret"], revenueMin: 5 });
    const url = buildApolloUrl(filters);
    const parsed = parseApolloUrl(url);
    expect(parsed.unknownParams).toEqual([]);
    expect(buildApolloUrl(parsed.filters)).toBe(url);
  });
  it("diff shows changed filters", () => {
    const a = canonicalize({ personTitles: ["CEO"] }), b = canonicalize({ personTitles: ["CEO", "Founder"] });
    expect(diffFilters(a, b)).toEqual(["personTitles: + Founder"]);
  });
});

describe("presets, suitability, expand/narrow", () => {
  it("OmniExport Türkiye machinery preset", () => {
    const { filters, explain } = presetFilters("omniexport", "Turkey", { subSector: "Machinery" });
    expect(filters.qOrganizationKeywordTags).toEqual(expect.arrayContaining(["machinery", "Makine"]));
    expect(filters.personTitles).toEqual(expect.arrayContaining(["Export Manager", "İhracat Müdürü", "Dış Ticaret Müdürü"]));
    expect(buildApolloUrl(filters)).toContain("personLocations[]=Turkey");
    expect(explain.contactEmailStatusV2).toContain("likely_to_engage");
  });
  it("Callypso Engage keeps unverified TR platforms out of the URL", () => {
    const { filters } = presetFilters("callypso-engage", "Turkey");
    expect(filters.postImportTechnologies).toEqual(expect.arrayContaining(["ikas", "Ticimax"]));
    expect(buildApolloUrl(filters)).not.toMatch(/ikas|ticimax/i);
  });
  it("flags local micro-business audiences", () => {
    expect(apolloSuitability("İstanbul'daki kuaförler").suitable).toBe(false);
    expect(apolloSuitability("makine üreticileri").suitable).toBe(true);
  });
  it("expands when too few, narrows when too many, each with a new URL", () => {
    const base = presetFilters("omniexport", "Germany").filters;
    const exp = adjustSearch(base, 10);
    expect(exp.direction).toBe("expand");
    expect(exp.suggestions[0].id).toBe("similar_titles");
    expect(new Set(exp.suggestions.map((s) => buildApolloUrl(s.filters))).size).toBe(exp.suggestions.length);
    const nar = adjustSearch(base, 9000);
    expect(nar.direction).toBe("narrow");
    expect(nar.suggestions[0].id).toBe("narrow_employees");
    expect(adjustSearch(base, 800).direction).toBe("ok");
  });
});

describe("audience generation", () => {
  it("rule-based suggestion asks for a country when missing", () => {
    expect(ruleBasedSuggestion("omniexport", "Makine üreticilerine teklif takip otomasyonu", null).needsCountry).toBe(true);
    const r = ruleBasedSuggestion("omniexport", "Türkiye'deki ihracat yapan makine üreticilerine yeni yurt dışı müşteri bulma", null);
    expect(r.needsCountry).toBe(false);
    expect(r.filters.personLocations).toEqual(["Turkey"]);
    expect(detectCountry("Hollanda'daki e-ticaret markaları")).toBe("Netherlands");
  });
  it("campaign-based uses rates with denominators and refuses small samples", () => {
    const rows: OutcomeRow[] = [];
    for (let i = 0; i < 60; i++) rows.push({ contacted: true, replied: false, positive: i < 9, meeting: false, won: false, lost: false, bounced: false, dims: { industry: "industrial", job_title: "Export Manager", employee_range: "11-50", country: "Turkey" } });
    for (let i = 0; i < 60; i++) rows.push({ contacted: true, replied: false, positive: i < 1, meeting: false, won: false, lost: false, bounced: false, dims: { industry: "food", job_title: "Owner", employee_range: "201-500", country: "Turkey" } });
    for (let i = 0; i < 5; i++) rows.push({ contacted: true, replied: false, positive: true, meeting: false, won: false, lost: false, bounced: false, dims: { industry: "chemicals", job_title: "CEO", employee_range: "1-10", country: "Turkey" } });
    const r = campaignBasedFilters(rows, null);
    expect(r.filters.qOrganizationKeywordTags).toEqual(expect.arrayContaining(["machinery"]));
    expect(r.filters.qOrganizationKeywordTags).not.toContain("chemicals"); // n=5 → small sample
    expect(r.filters.personTitles).toContain("Export Manager");
    expect(r.filters.personTitles).not.toContain("Owner");
    expect(r.filters.personLocations).toEqual(["Turkey"]);
  });
  it("campaign-based states missing data", () => {
    expect(campaignBasedFilters([], "Germany").warnings.join(" ")).toContain("yeterli veri yok");
  });
  it("reference companies → common attributes, not Apollo lookalike", () => {
    const r = referenceCompanyFilters([
      { name: "A", category: "cosmetics", industry: null, country: "Netherlands", employee_count: 30, technologies: ["Shopify"], signals: ["meta_pixel"] },
      { name: "B", category: "cosmetics", industry: null, country: "Netherlands", employee_count: 45, technologies: ["Shopify"], signals: ["meta_pixel"] },
    ], null);
    expect(r.filters.personLocations).toEqual(["Netherlands"]);
    expect(r.filters.qOrganizationKeywordTags).toEqual(expect.arrayContaining(["cosmetics"]));
    expect(r.filters.currentlyUsingAnyOfTechnologyUids).toEqual(["shopify"]);
    expect(r.filters.organizationNumEmployeesRanges).toEqual(expect.arrayContaining(["21,50"]));
    expect(r.note).toContain("AI Lookalike");
  });
});

describe("docs/apollo-url-rules.md (user's Apollo URL Üretici) examples", () => {
  const params = (u: string) => u.split("?")[1].split("&").sort();
  const docUrls = () => {
    const md = readFileSync("docs/apollo-url-rules.md", "utf8");
    return [...md.matchAll(/```\n(https:\/\/app\.apollo\.io\/[^\n]+)\n```/g)].map((m) => m[1])
      .filter((u) => !u.endsWith("...") && !/UNVAN|ULKE|SEKTOR/.test(u)); // skip the fill-in template
  };
  it("contains all 8 global + 4 Türkiye example URLs", () => { expect(docUrls().length).toBe(12); });
  it("every example parses without unknown params, passes validation and regenerates the same parameter set", () => {
    for (const u of docUrls()) {
      assertValidApolloUrl(u);
      const { filters, unknownParams } = parseApolloUrl(u);
      expect(unknownParams, u).toEqual([]);
      const rebuilt = buildApolloUrl(filters);
      assertValidApolloUrl(rebuilt);
      expect(params(rebuilt), u).toEqual(params(u));
    }
  });
  it("people examples are reproduced character-for-character", () => {
    const people = docUrls().filter((u) => u.includes("#/people"));
    expect(people.length).toBe(10);
    for (const u of people) expect(buildApolloUrl(parseApolloUrl(u).filters)).toBe(u);
  });
  it("T1 (Türkiye yazılım) is reproduced from rules: bilingual titles, Turkey+Türkiye, verified+likely_to_engage, no catch-all exclusion", () => {
    const t1 = docUrls().find((u) => u.includes("Yaz%C4%B1l%C4%B1m") && u.includes("#/people"))!;
    const f = canonicalize({
      personTitles: ["Founder", "Kurucu", "Genel Müdür", "General Manager", "CTO"], personSeniorities: ["owner", "founder", "c_suite"],
      personLocations: ["Turkey", "Türkiye"], organizationNumEmployeesRanges: ["11,20", "21,50", "51,100"],
      qOrganizationKeywordTags: ["software", "Yazılım", "Bilişim"], includedOrganizationKeywordFields: ["tags", "name"], contactEmailStatusV2: ["verified", "likely_to_engage"],
    });
    expect(buildApolloUrl(f)).toBe(t1);
  });
});

describe("quality warnings from the doc", () => {
  it("flags single title, missing verified, Turkish words in global search, catch-all exclusion in Türkiye", async () => {
    const { qualityWarnings } = await import("@/lib/apollo/presets");
    expect(qualityWarnings(canonicalize({ personLocations: ["Netherlands"], personTitles: ["Owner"], qOrganizationKeywordTags: ["diş kliniği", "x"] })).join(" ")).toMatch(/3–6 unvan[\s\S]*verified[\s\S]*İngilizce/);
    expect(qualityWarnings(canonicalize({ personLocations: ["Turkey"], personTitles: ["A", "B", "C"], qOrganizationKeywordTags: ["a", "b"], includedOrganizationKeywordFields: ["tags"], contactEmailStatusV2: ["verified"], contactEmailExcludeCatchAll: true })).join(" ")).toMatch(/Kural 5[\s\S]*Kural 4b/);
    const { apolloSuitability } = await import("@/lib/apollo/presets");
    expect(apolloSuitability("öğrenciler için uygulama").suitable).toBe(false);
  });
});
