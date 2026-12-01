/**
 * Pure row normalization + classification for imports (unit tested), and the DB-backed job handler.
 */
import { normalizeDomain, normalizeEmail, normalizeLinkedIn, splitName, isFreeMailDomain, employeeRange } from "../normalize";
import { parseSalutation, parseEmployeeCount, normalizeEmailStatus, type TargetField } from "./mapping";
import { fold } from "../text";

export type NormalizedRow = {
  emailStatus: string | null;
  contact: Record<string, unknown> | null;
  company: Record<string, unknown> | null;
  email: string | null;
  domain: string | null;
  linkedin: string | null;
  custom: Record<string, string>;
  issues: string[];
};

export function normalizeRow(raw: Record<string, string>, mapping: Record<string, TargetField | null>): NormalizedRow {
  const get = (f: TargetField) => {
    const h = Object.keys(mapping).find((k) => mapping[k] === f);
    const v = h ? raw[h] : undefined;
    return v == null || String(v).trim() === "" ? null : String(v).trim();
  };
  const custom: Record<string, string> = {};
  for (const [h, f] of Object.entries(mapping)) if (!f && raw[h] != null && String(raw[h]).trim() !== "") custom[h] = String(raw[h]);

  const issues: string[] = [];
  const rawEmail = get("email");
  const email = normalizeEmail(rawEmail);
  if (rawEmail && !email) issues.push("invalid_email_format");
  if (!rawEmail) issues.push("missing_email");
  const emailDomain = email?.split("@")[1] ?? null;
  const domain = normalizeDomain(get("domain")) ?? normalizeDomain(get("website")) ?? (emailDomain && !isFreeMailDomain(emailDomain) ? emailDomain : null);
  if (!get("website") && !get("domain")) issues.push("missing_website");
  if (!domain) issues.push("missing_domain");

  let first = get("first_name"), last = get("last_name");
  const full = get("full_name");
  if (!first && !last && full) ({ first, last } = splitName(full));
  const linkedin = normalizeLinkedIn(get("linkedin_url"));
  const emp = parseEmployeeCount(get("employee_count"));

  const hasPerson = !!(email || linkedin || first || last);
  return {
    email, domain, linkedin, custom, issues, emailStatus: normalizeEmailStatus(get("email_status")),
    contact: hasPerson ? {
      first_name: first, last_name: last, full_name: full ?? ([first, last].filter(Boolean).join(" ") || null),
      job_title: get("job_title"), seniority: get("seniority"), department: get("department"), phone: get("phone"),
      linkedin_url: linkedin, primary_email: email, salutation: parseSalutation(get("salutation")), custom_fields: custom,
    } : null,
    company: domain || get("company_name") ? {
      domain, legal_name: get("company_name"), brand_name: get("brand_name"), website: get("website") ?? (domain ? `https://${domain}` : null),
      industry: get("industry"), sub_industry: get("sub_industry"), country: get("country"), city: get("city"),
      employee_count: emp, employee_range: employeeRange(emp), revenue_range: get("revenue_range"),
      technologies: get("technologies")?.split(/[,;|]/).map((x) => x.trim()).filter(Boolean) ?? [], linkedin_url: get("company_linkedin_url"),
    } : null,
  };
}

/** Within-file duplicate keys. */
export function dedupeKey(r: NormalizedRow): string | null {
  if (r.email) return `e:${r.email}`;
  if (r.linkedin) return `l:${r.linkedin}`;
  if (r.domain && r.contact?.full_name) return `n:${r.domain}:${fold(String(r.contact.full_name))}`;
  return null;
}

export type ImportStats = {
  total_rows: number; unique_contacts: number; unique_companies: number; duplicate_records: number;
  previously_contacted: number; excluded: number; missing_websites: number; missing_emails: number;
  invalid_rows: number; research_pending: number; ready_for_enrichment: number; merged_existing: number;
};

export const emptyStats = (): ImportStats => ({
  total_rows: 0, unique_contacts: 0, unique_companies: 0, duplicate_records: 0, previously_contacted: 0, excluded: 0,
  missing_websites: 0, missing_emails: 0, invalid_rows: 0, research_pending: 0, ready_for_enrichment: 0, merged_existing: 0,
});
