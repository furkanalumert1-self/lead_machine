import type { SupabaseClient } from "@supabase/supabase-js";
import { renderTemplate } from "./personalization/engine";

export type LeadPayload = {
  contactId: string; companyId: string | null; email: string; domain: string | null;
  first_name: string | null; last_name: string | null; company_name: string | null; website: string | null; job_title: string | null;
  custom_variables: Record<string, string>;
};

/**
 * Builds Instantly lead payloads. Custom variable names keep their exact case.
 * `mapping` maps Instantly variable name -> our variable name (default: identity).
 * Leads missing any required variable are returned in `blocked` and never pushed.
 */
export async function buildLeadPayloads(sb: SupabaseClient, ws: string, contactIds: string[], mapping: Record<string, string>, requiredVars: string[] | null) {
  const leads: LeadPayload[] = [];
  const blocked: Array<{ contactId: string; missing: string[] }> = [];
  for (let i = 0; i < contactIds.length; i += 200) {
    const ids = contactIds.slice(i, i + 200);
    const { data: contacts } = await sb.from("contacts").select("id, first_name, last_name, job_title, primary_email, company_id, assigned_product_id, companies(domain, legal_name, brand_name, website)").in("id", ids).eq("workspace_id", ws);
    const companyIds = [...new Set((contacts ?? []).map((c) => c.company_id).filter(Boolean))];
    const { data: recs } = companyIds.length
      ? await sb.from("personalization_records").select("company_id, contact_id, product_id, variable_name, value").in("company_id", companyIds).eq("is_current", true)
      : { data: [] as Array<{ company_id: string; contact_id: string | null; product_id: string; variable_name: string; value: string | null }> };
    for (const c of contacts ?? []) {
      if (!c.primary_email) { blocked.push({ contactId: c.id, missing: ["email"] }); continue; }
      const co = c.companies as unknown as { domain: string | null; legal_name: string | null; brand_name: string | null; website: string | null } | null;
      const vars: Record<string, string> = {};
      for (const r of (recs ?? []).filter((r) => r.company_id === c.company_id && (!r.product_id || r.product_id === c.assigned_product_id))) {
        if (r.contact_id && r.contact_id !== c.id) continue;
        if (r.value) vars[r.variable_name] = r.value;
      }
      const custom: Record<string, string> = {};
      const names = Object.keys(mapping).length ? Object.entries(mapping) : Object.keys(vars).map((k) => [k, k] as [string, string]);
      for (const [instantlyName, ours] of names) if (vars[ours]) custom[instantlyName] = vars[ours];
      const missing = (requiredVars ?? []).filter((v) => !custom[v] && !vars[v]);
      if (missing.length) { blocked.push({ contactId: c.id, missing }); continue; }
      leads.push({
        contactId: c.id, companyId: c.company_id, email: c.primary_email.toLowerCase(), domain: co?.domain ?? null,
        first_name: c.first_name, last_name: c.last_name, company_name: co?.brand_name ?? co?.legal_name ?? null,
        website: co?.website ?? null, job_title: c.job_title, custom_variables: custom,
      });
    }
  }
  return { leads, blocked };
}

const CORE_MAP: Record<string, keyof LeadPayload> = { firstName: "first_name", lastName: "last_name", companyName: "company_name", website: "website", email: "email", jobTitle: "job_title" };

/** Email preview with real values; any unresolved {{var}} is reported (push is blocked by caller). */
export function previewEmail(subject: string, body: string, lead: LeadPayload) {
  const vars: Record<string, string | null> = { ...lead.custom_variables };
  for (const [k, f] of Object.entries(CORE_MAP)) vars[k] = (lead[f] as string) ?? null;
  const s = renderTemplate(subject, vars);
  const b = renderTemplate(body, vars);
  return { subject: s.text, body: b.text, missing: [...new Set([...s.missing, ...b.missing])] };
}
