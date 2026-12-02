import { describe, it, expect } from "vitest";
import { fileStats } from "@/lib/import/dry-run";

describe("import dry-run fileStats", () => {
  it("counts in-file duplicate emails (case-insensitive), emails and missing websites", () => {
    const rows = [
      { E: "Ali@Firma.com", W: "https://www.firma.com/" },
      { E: "ali@firma.com", W: "firma.com" },
      { E: "", W: "" },
      { E: "veli@diger.com.tr", W: "diger.com.tr" },
    ];
    const r = fileStats(rows, { E: "email", W: "website" });
    expect(r.withEmail).toBe(3);
    expect(r.dup).toBe(1);
    expect(r.noSite).toBe(1);
    expect(r.emails).toEqual(["ali@firma.com", "veli@diger.com.tr"]);
    expect(r.domains).toEqual(["firma.com", "diger.com.tr"]);
  });
  it("works without an email column", () => {
    const r = fileStats([{ D: "a.com" }], { D: "domain" });
    expect(r.withEmail).toBe(0); expect(r.domains).toEqual(["a.com"]);
  });
});
