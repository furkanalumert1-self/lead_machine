import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDomain, normalizeEmail } from "@/lib/normalize";
import { evaluateSuppression, loadSuppressionsFor } from "@/lib/suppression";

export type DryRun = {
  rows: number; with_email: number; file_duplicates: number; existing_contacts: number; previously_contacted: number;
  suppressed: number; suppressed_mandatory: number; missing_website: number; computed_at: string;
};

/** Pure part (unit-tested): in-file duplicates and missing fields from mapped rows. */
export function fileStats(rows: Array<Record<string, string>>, mapping: Record<string, string | null>) {
  const col = (f: string) => Object.entries(mapping).find(([, v]) => v === f)?.[0];
  const ec = col("email"), dc = col("domain") ?? col("website");
  const seen = new Set<string>(); let dup = 0, withEmail = 0, noSite = 0;
  const emails: string[] = [], domains: string[] = [];
  for (const r of rows) {
    const e = ec ? normalizeEmail(r[ec]) : null; const d = dc ? normalizeDomain(r[dc]) : null;
    if (e) { withEmail++; if (seen.has(e)) dup++; else { seen.add(e); emails.push(e); } }
    if (d) domains.push(d); else noSite++;
  }
  return { emails, domains: [...new Set(domains)], withEmail, dup, noSite };
}

/** Read-only preview before the import is committed: nothing is written. */
export async function dryRunImport(sb: SupabaseClient, ws: string, rows: Array<Record<string, string>>, mapping: Record<string, string | null>, productId: string | null): Promise<DryRun> {
  const f = fileStats(rows, mapping);
  let existing = 0, contacted = 0;
  for (let i = 0; i < f.emails.length; i += 300) {
    const { data } = await sb.from("contacts").select("primary_email, last_contacted_at").eq("workspace_id", ws).in("primary_email", f.emails.slice(i, i + 300));
    existing += data?.length ?? 0; contacted += (data ?? []).filter((c) => c.last_contacted_at).length;
  }
  const sup = await loadSuppressionsFor(sb, ws, [...f.emails, ...f.domains]);
  const dc = Object.entries(mapping).find(([, v]) => v === "domain" || v === "website")?.[0];
  const ec = Object.entries(mapping).find(([, v]) => v === "email")?.[0];
  let suppressed = 0, mandatory = 0;
  if (sup.length) for (const r of rows) {
    const hits = evaluateSuppression({ email: ec ? r[ec] : null, domain: dc ? r[dc] : null, companyId: null }, sup, productId);
    if (hits.length) { suppressed++; if (hits.some((h) => h.mandatory)) mandatory++; }
  }
  return { rows: rows.length, with_email: f.withEmail, file_duplicates: f.dup, existing_contacts: existing, previously_contacted: contacted, suppressed, suppressed_mandatory: mandatory, missing_website: f.noSite, computed_at: new Date().toISOString() };
}
