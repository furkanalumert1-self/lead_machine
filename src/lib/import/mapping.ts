/**
 * Column auto-mapping for CSV/XLSX imports (Apollo, Leadmash, purchased lists, Instantly exports).
 * Unmapped columns are NEVER dropped: they are kept in custom_fields and in import_rows.raw.
 */
import { fold } from "../text";
export const TARGET_FIELDS = [
  "first_name", "last_name", "full_name", "email", "job_title", "seniority", "department", "phone", "linkedin_url",
  "company_name", "brand_name", "domain", "website", "industry", "sub_industry", "country", "city",
  "employee_count", "revenue_range", "technologies", "company_linkedin_url", "salutation", "email_status",
] as const;
export type TargetField = (typeof TARGET_FIELDS)[number];

const SYNONYMS: Record<TargetField, string[]> = {
  first_name: ["first name", "firstname", "first_name", "ad", "isim", "adı", "given name", "fname"],
  last_name: ["last name", "lastname", "last_name", "soyad", "soyadı", "surname", "family name", "lname"],
  full_name: ["name", "full name", "fullname", "ad soyad", "adı soyadı", "contact name", "kişi", "person name"],
  email: ["email", "e-mail", "email address", "e-posta", "eposta", "mail", "work email", "contact email", "business email"],
  job_title: ["title", "job title", "position", "pozisyon", "unvan", "ünvan", "görev", "role", "designation"],
  seniority: ["seniority", "kıdem", "level"],
  department: ["department", "departments", "departman", "bölüm", "function"],
  phone: ["phone", "telefon", "mobile", "phone number", "work direct phone", "mobile phone", "corporate phone", "gsm", "tel"],
  linkedin_url: ["linkedin", "linkedin url", "person linkedin url", "linkedin profile", "linkedin_url", "li url"],
  company_name: ["company", "company name", "firma", "firma adı", "şirket", "şirket adı", "organization", "organization name", "account name", "ticari unvan"],
  brand_name: ["brand", "marka", "brand name", "marka adı"],
  domain: ["domain", "company domain", "website domain", "alan adı"],
  website: ["website", "web site", "web sitesi", "url", "company website", "site", "homepage", "web"],
  industry: ["industry", "sektör", "sector", "industry type"],
  sub_industry: ["sub industry", "sub-industry", "alt sektör", "subindustry"],
  country: ["country", "ülke", "company country", "hq country"],
  city: ["city", "şehir", "il", "company city", "location city"],
  employee_count: ["employees", "# employees", "employee count", "number of employees", "çalışan sayısı", "headcount", "company size", "estimated num employees"],
  revenue_range: ["revenue", "annual revenue", "ciro", "revenue range"],
  technologies: ["technologies", "tech stack", "teknolojiler"],
  company_linkedin_url: ["company linkedin url", "company linkedin", "organization linkedin"],
  salutation: ["salutation", "hitap", "gender", "cinsiyet", "title prefix"],
  email_status: ["email status", "email_status", "e-posta durumu", "email verification", "verification status", "email verification status"],
};

/** Source email status → normalized token. "likely to engage"/catch-all are NOT verified. */
export function normalizeEmailStatus(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["verified", "valid", "deliverable"].includes(s)) return "verified";
  if (["likely_to_engage", "likely"].includes(s)) return "likely_to_engage";
  if (["catch_all", "catchall", "accept_all", "accept_all_unverifiable"].includes(s)) return "catch_all";
  if (["invalid", "undeliverable", "bounced"].includes(s)) return "invalid";
  if (["unavailable", "unverified", "unknown", "guessed", "extrapolated"].includes(s)) return "unverified";
  return s.slice(0, 40);
}

const PERSON_FIELDS = new Set<TargetField>(["first_name", "last_name", "full_name", "email", "email_status", "job_title", "seniority", "department", "phone", "linkedin_url", "salutation"]);

const norm = (s: string) => fold(s).replace(/[_\-.]/g, " ").replace(/\s+/g, " ").trim();

/** Returns header -> target field (or null). Each target used at most once (best match wins). */
export function autoMap(headers: string[]): Record<string, TargetField | null> {
  const result: Record<string, TargetField | null> = {};
  const used = new Set<TargetField>();
  // pass 1 exact synonyms, pass 2 contains
  for (const pass of [1, 2]) {
    for (const h of headers) {
      if (result[h]) continue;
      const nh = norm(h);
      for (const f of TARGET_FIELDS) {
        if (used.has(f)) continue;
        const syn = SYNONYMS[f].map(norm);
        // pass 2 (fuzzy) never maps company-ish headers to person fields ("Company Name for Emails" ≠ full_name)
        if (pass === 2 && PERSON_FIELDS.has(f) && /(company|organization|organisation|firma|şirket|account)/.test(nh)) continue;
        const hit = pass === 1 ? syn.includes(nh) : syn.some((s) => s.length > 4 && (nh.includes(s) || (nh.length > 4 && s.includes(nh))));
        if (hit) { result[h] = f; used.add(f); break; }
      }
    }
  }
  for (const h of headers) if (!(h in result)) result[h] = null;
  return result;
}

/** Salutation is stored only when explicitly given (never inferred from first names). */
export function parseSalutation(v: string | null | undefined): "bey" | "hanim" | "mr" | "ms" | "unknown" {
  const s = norm(v ?? "");
  if (["bey", "erkek", "male", "m", "bay"].includes(s)) return "bey";
  if (["hanım", "hanim", "kadın", "kadin", "female", "f", "bayan"].includes(s)) return "hanim";
  if (["mr", "mr."].includes(s)) return "mr";
  if (["ms", "mrs", "ms.", "mrs.", "miss"].includes(s)) return "ms";
  return "unknown";
}

export function parseEmployeeCount(v: unknown): number | null {
  if (v == null || v === "") return null;
  const s = String(v).replace(/[.,\s]/g, "");
  const range = s.match(/^(\d+)-(\d+)$/);
  if (range) return Math.round((Number(range[1]) + Number(range[2])) / 2);
  const n = Number(s.replace(/\+$/, ""));
  return isFinite(n) && n > 0 ? n : null;
}
