import { describe, it, expect } from "vitest";
import { parseImportFile } from "@/lib/import/parse";
import { autoMap } from "@/lib/import/mapping";
import { normalizeRow, dedupeKey } from "@/lib/import/process";
import { evaluateSuppression } from "@/lib/suppression";
import * as XLSX from "xlsx";

// Apollo-style export headers (LeadMash exports Apollo searches in this shape)
const CSV = `First Name,Last Name,Title,Company,Company Name for Emails,Email,Email Status,Seniority,Person Linkedin Url,Website,# Employees,Industry,City,Country,Technologies,Custom Note
Ayşe,Yılmaz,İhracat Müdürü,Demirtaş Makina San. ve Tic. A.Ş.,Demirtaş Makina,ayse@demirtasmakina.com.tr,Verified,Manager,http://www.linkedin.com/in/ayse-yilmaz,http://www.demirtasmakina.com.tr,45,Machinery,Konya,Turkey,"WordPress, Google Analytics",fuar
Mehmet,Kaya,Genel Müdür,Demirtaş Makina San. ve Tic. A.Ş.,Demirtaş Makina,mehmet@demirtasmakina.com.tr,Likely to engage,Director,,http://www.demirtasmakina.com.tr,45,Machinery,Konya,Turkey,,
Ayşe,Yılmaz,İhracat Müdürü,Demirtaş Makina,Demirtaş Makina,AYSE@demirtasmakina.com.tr,Verified,Manager,,demirtasmakina.com.tr,45,Machinery,Konya,Turkey,,dup
Can,Ak,Owner,Rakip Ltd,Rakip,can@rakip.com,Verified,Owner,,rakip.com,12,Machinery,Istanbul,Turkey,,
`;

describe("LeadMash / Apollo CSV import", () => {
  const parsed = parseImportFile("leadmash.csv", new TextEncoder().encode(CSV).buffer as ArrayBuffer);
  const mapping = autoMap(parsed.headers);
  const rows = parsed.rows.map((r) => normalizeRow(r, mapping));

  it("auto-maps Apollo export columns and keeps unknown ones", () => {
    expect(mapping).toMatchObject({ "First Name": "first_name", Title: "job_title", Company: "company_name", Email: "email", "Email Status": "email_status", "Person Linkedin Url": "linkedin_url", Website: "website", "# Employees": "employee_count", Country: "country", "Company Name for Emails": null, "Custom Note": null });
  });
  it("normalizes email/domain/linkedin, preserves original custom columns", () => {
    expect(rows[0]).toMatchObject({ email: "ayse@demirtasmakina.com.tr", domain: "demirtasmakina.com.tr", linkedin: "https://www.linkedin.com/in/ayse-yilmaz", emailStatus: "verified" });
    expect(rows[0].custom).toEqual({ "Company Name for Emails": "Demirtaş Makina", "Custom Note": "fuar" });
    expect(rows[0].company?.employee_count).toBe(45);
    expect(rows[1].emailStatus).toBe("likely_to_engage");
  });
  it("detects in-file duplicates case-insensitively and groups contacts by company domain", () => {
    expect(dedupeKey(rows[0])).toBe(dedupeKey(rows[2]));
    expect(new Set(rows.map((r) => r.domain)).size).toBe(2);
  });
  it("exclusion check blocks competitor domains", () => {
    const supp = [{ level: "domain", value: "rakip.com", reason: "competitor", is_mandatory: false, product_id: null, expires_at: null }];
    expect(evaluateSuppression({ email: rows[3].email, domain: rows[3].domain, companyId: null }, supp, null)).toHaveLength(1);
    expect(evaluateSuppression({ email: rows[0].email, domain: rows[0].domain, companyId: null }, supp, null)).toHaveLength(0);
  });
  it("parses the same data from XLSX", () => {
    const ws = XLSX.utils.aoa_to_sheet([parsed.headers, ...parsed.rows.map((r) => parsed.headers.map((h) => r[h]))]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const x = parseImportFile("leadmash.xlsx", buf);
    expect(x.headers).toEqual(parsed.headers);
    expect(x.rows[0].Email).toBe("ayse@demirtasmakina.com.tr");
  });
});
