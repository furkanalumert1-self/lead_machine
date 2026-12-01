import { describe, it, expect } from "vitest";
import { normalizeDomain, normalizeEmail, normalizeLinkedIn, rootDomain, splitName, stripLegalSuffix, employeeRange } from "@/lib/normalize";

describe("normalize", () => {
  it("normalizes domains", () => {
    expect(normalizeDomain("https://WWW.Example.com.tr/path?x=1")).toBe("example.com.tr");
    expect(normalizeDomain("www2.shop.example.com:8080")).toBe("shop.example.com");
    expect(normalizeDomain("info@kocabey.com")).toBe("kocabey.com");
    expect(normalizeDomain("not a domain")).toBeNull();
    expect(normalizeDomain("")).toBeNull();
  });
  it("finds root domain with multi-part TLD", () => {
    expect(rootDomain("shop.example.com.tr")).toBe("example.com.tr");
    expect(rootDomain("a.b.example.com")).toBe("example.com");
  });
  it("normalizes email & linkedin", () => {
    expect(normalizeEmail(" Ali@Firma.COM ")).toBe("ali@firma.com");
    expect(normalizeEmail("mailto:x@y.io")).toBe("x@y.io");
    expect(normalizeEmail("bad@")).toBeNull();
    expect(normalizeLinkedIn("http://tr.linkedin.com/in/ayse-y/?trk=x")).toBe("https://www.linkedin.com/in/ayse-y");
    expect(normalizeLinkedIn("https://example.com")).toBeNull();
  });
  it("splits names and strips legal suffixes", () => {
    expect(splitName("Ayşe Nur Yılmaz")).toEqual({ first: "Ayşe Nur", last: "Yılmaz" });
    expect(stripLegalSuffix("Kocabey Mağazacılık Sanayi ve Ticaret Ltd. Şti.")).toBe("Kocabey Mağazacılık");
    expect(employeeRange(120)).toBe("51-200");
  });
});
