/**
 * Company / contact upsert with field-level merge:
 * - existing non-empty values are NOT overwritten by a lower-priority source
 * - every merged field records {source, verified_at, confidence} in field_sources
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDomain, normalizeEmail, normalizeLinkedIn } from "./normalize";

type Dict = Record<string, unknown>;
export type FieldSource = { source: string; confidence?: number; verified_at?: string };

function isEmpty(v: unknown) {
  return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
}

/** Returns fields of `incoming` that fill empty slots in `existing` (or override when `override`=true). */
export function mergeFields(existing: Dict | null, incoming: Dict, src: FieldSource, override = false) {
  const patch: Dict = {};
  const fs: Dict = { ...((existing?.field_sources as Dict) ?? {}) };
  for (const [k, v] of Object.entries(incoming)) {
    if (isEmpty(v)) continue;
    if (existing && !isEmpty(existing[k]) && !override) continue;
    if (existing && existing[k] === v) continue;
    patch[k] = v;
    fs[k] = { source: src.source, confidence: src.confidence ?? null, verified_at: src.verified_at ?? new Date().toISOString() };
  }
  if (Object.keys(patch).length) patch.field_sources = fs;
  return patch;
}

const COMPANY_COLS = "id, domain, legal_name, brand_name, website, industry, sub_industry, country, city, employee_count, employee_range, revenue_range, technologies, linkedin_url, field_sources, provider_ids, custom_fields";

export async function upsertCompanies(sb: SupabaseClient, ws: string, items: Array<Dict & { domain: string | null }>, src: FieldSource) {
  const byDomain = new Map<string, Dict>();
  for (const it of items) {
    const d = normalizeDomain(it.domain);
    if (!d) continue;
    byDomain.set(d, { ...(byDomain.get(d) ?? {}), ...Object.fromEntries(Object.entries(it).filter(([, v]) => !isEmpty(v))), domain: d });
  }
  const domains = [...byDomain.keys()];
  const result = new Map<string, string>();
  if (!domains.length) return result;
  for (let i = 0; i < domains.length; i += 200) {
    const chunk = domains.slice(i, i + 200);
    const { data: existing, error } = await sb.from("companies").select(COMPANY_COLS).eq("workspace_id", ws).in("domain", chunk);
    if (error) throw error;
    const exMap = new Map((existing ?? []).map((e) => [e.domain as string, e as Dict]));
    const inserts: Dict[] = [];
    for (const d of chunk) {
      const inc = byDomain.get(d)!;
      const ex = exMap.get(d);
      if (ex) {
        result.set(d, ex.id as string);
        const patch = mergeFields(ex, inc, src);
        if (Object.keys(patch).length) await sb.from("companies").update(patch).eq("id", ex.id as string);
      } else {
        inserts.push({ workspace_id: ws, ...inc, field_sources: mergeFields(null, inc, src).field_sources ?? {} });
      }
    }
    if (inserts.length) {
      const { data: ins, error: e2 } = await sb.from("companies")
        .upsert(inserts, { onConflict: "workspace_id,domain", ignoreDuplicates: true }).select("id, domain");
      if (e2) throw e2;
      ins?.forEach((r) => result.set(r.domain, r.id));
      const missing = inserts.map((x) => x.domain as string).filter((d) => !result.has(d));
      if (missing.length) {
        const { data: again } = await sb.from("companies").select("id, domain").eq("workspace_id", ws).in("domain", missing);
        again?.forEach((r) => result.set(r.domain, r.id));
      }
    }
  }
  return result;
}

const CONTACT_COLS = "id, primary_email, linkedin_url, first_name, last_name, full_name, job_title, seniority, department, phone, company_id, field_sources, provider_ids, lead_source, custom_fields";

/** Upserts contacts keyed by email (fallback LinkedIn). Returns email|linkedin -> contact id. */
export async function upsertContacts(sb: SupabaseClient, ws: string, items: Dict[], src: FieldSource) {
  const result = new Map<string, string>();
  const norm = items.map((it) => ({
    ...it,
    primary_email: normalizeEmail(it.primary_email as string),
    linkedin_url: normalizeLinkedIn(it.linkedin_url as string),
  })).filter((it) => it.primary_email || it.linkedin_url);
  for (let i = 0; i < norm.length; i += 200) {
    const chunk = norm.slice(i, i + 200);
    const emails = chunk.map((c) => c.primary_email).filter(Boolean) as string[];
    const lis = chunk.map((c) => c.linkedin_url).filter(Boolean) as string[];
    const found: Dict[] = [];
    if (emails.length) {
      const { data, error } = await sb.from("contacts").select(CONTACT_COLS).eq("workspace_id", ws).in("primary_email", emails);
      if (error) throw error;
      found.push(...(data ?? []));
    }
    if (lis.length) {
      const { data } = await sb.from("contacts").select(CONTACT_COLS).eq("workspace_id", ws).in("linkedin_url", lis);
      found.push(...(data ?? []));
    }
    const byEmail = new Map(found.filter((f) => f.primary_email).map((f) => [f.primary_email as string, f]));
    const byLi = new Map(found.filter((f) => f.linkedin_url).map((f) => [f.linkedin_url as string, f]));
    for (const c of chunk) {
      const key = (c.primary_email ?? c.linkedin_url) as string;
      const ex = (c.primary_email && byEmail.get(c.primary_email)) || (c.linkedin_url && byLi.get(c.linkedin_url)) || null;
      if (ex) {
        result.set(key, ex.id as string);
        const patch = mergeFields(ex, c, src);
        if (Object.keys(patch).length) await sb.from("contacts").update(patch).eq("id", ex.id as string);
      } else {
        const row = { workspace_id: ws, ...c, field_sources: mergeFields(null, c, src).field_sources ?? {} };
        const { data, error } = await sb.from("contacts").insert(row).select("id").single();
        if (error) {
          if (error.code === "23505") {
            const { data: again } = await sb.from("contacts").select("id").eq("workspace_id", ws)
              .or(`primary_email.eq.${c.primary_email ?? "__none__"},linkedin_url.eq.${c.linkedin_url ?? "__none__"}`).limit(1).maybeSingle();
            if (again) result.set(key, again.id);
            continue;
          }
          throw error;
        }
        result.set(key, data.id);
        if (c.primary_email) {
          await sb.from("contact_emails").upsert(
            { workspace_id: ws, contact_id: data.id, email: c.primary_email, is_primary: true, source: src.source },
            { onConflict: "workspace_id,email", ignoreDuplicates: true },
          );
        }
      }
    }
  }
  return result;
}
