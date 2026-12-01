/**
 * Discovery provider adapters. Each adapter only uses endpoints/filters documented by the provider
 * (Apollo: docs.apollo.io; Prospeo: prospeo.io/api-docs — verified 2026-12-01).
 * Unsupported capabilities return `unsupported` instead of being emulated.
 */
import { fetchJson, throttle } from "./http";
import { normalizeDomain } from "../normalize";

export type DiscoveryFilters = {
  countries?: string[];            // free text for Apollo; exact location strings for Prospeo
  industries?: string[];           // provider-specific industry names
  keywords?: string[];
  employeeMin?: number | null;
  employeeMax?: number | null;
  excludeDomains?: string[];
  lookalikeOf?: { providerIds?: string[]; domains?: string[]; icpText?: string };
};

export type FoundCompany = {
  providerId: string; name: string | null; domain: string | null; website: string | null; industry: string | null;
  country: string | null; city: string | null; employeeCount: number | null; linkedinUrl: string | null; keywords: string[]; raw: unknown;
};
export type FoundPerson = {
  providerId: string; firstName: string | null; lastName: string | null; fullName: string | null; title: string | null;
  seniority: string | null; departments: string[]; linkedinUrl: string | null; companyDomain: string | null; companyProviderId: string | null;
  email: string | null; emailStatus: string | null; raw: unknown;
};

export interface DiscoveryProvider {
  name: "apollo" | "prospeo";
  searchCompanies(f: DiscoveryFilters, page: number): Promise<{ companies: FoundCompany[]; totalPages: number | null; creditsUsed: number }>;
  searchPeople(p: { domains: string[]; titles?: string[]; seniorities?: string[]; perCompany?: number; page?: number }): Promise<{ people: FoundPerson[]; creditsUsed: number }>;
  enrichPerson(p: FoundPerson): Promise<{ person: FoundPerson | null; creditsUsed: number }>;
}

// ------------------------------------------------------------------ Apollo
const APOLLO = "https://api.apollo.io/api/v1";
function apolloRange(min?: number | null, max?: number | null): string[] {
  if (min == null && max == null) return [];
  return [`${min ?? 1},${max ?? 1000000}`];
}
export class ApolloProvider implements DiscoveryProvider {
  name = "apollo" as const;
  constructor(private key: string) {}
  private async post<T>(path: string, params: Record<string, unknown>, body?: unknown): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      if (Array.isArray(v)) v.forEach((x) => q.append(`${k}[]`, String(x)));
      else q.set(k, String(v));
    }
    await throttle("apollo", 350); // search limit 200/min on paid plans
    return fetchJson<T>(`${APOLLO}${path}?${q}`, { method: "POST", headers: { "x-api-key": this.key, "Content-Type": "application/json", "Cache-Control": "no-cache" }, body: body ? JSON.stringify(body) : undefined });
  }
  async searchCompanies(f: DiscoveryFilters, page: number) {
    const r = await this.post<{ organizations?: Array<Record<string, unknown>>; accounts?: Array<Record<string, unknown>>; pagination?: { total_pages?: number } }>("/mixed_companies/search", {
      organization_locations: f.countries, organization_num_employees_ranges: apolloRange(f.employeeMin, f.employeeMax),
      q_organization_keyword_tags: [...(f.keywords ?? []), ...(f.industries ?? [])].slice(0, 150),
      lookalike_organization_ids: f.lookalikeOf?.providerIds?.slice(0, 5), page, per_page: 100,
    });
    const orgs = [...(r.organizations ?? []), ...(r.accounts ?? [])];
    return {
      companies: orgs.map((o) => ({
        providerId: String(o.organization_id ?? o.id), name: (o.name as string) ?? null,
        domain: normalizeDomain((o.primary_domain as string) ?? (o.website_url as string)), website: (o.website_url as string) ?? null,
        industry: (o.industry as string) ?? null, country: (o.country as string) ?? null, city: (o.city as string) ?? null,
        employeeCount: (o.estimated_num_employees as number) ?? null, linkedinUrl: (o.linkedin_url as string) ?? null, keywords: (o.keywords as string[]) ?? [], raw: o,
      })).filter((c) => !f.excludeDomains?.includes(c.domain ?? "")),
      totalPages: r.pagination?.total_pages ?? null, creditsUsed: orgs.length ? 1 : 0, // docs: 1 credit per page
    };
  }
  async searchPeople(p: { domains: string[]; titles?: string[]; seniorities?: string[]; page?: number }) {
    const r = await this.post<{ people?: Array<Record<string, unknown>> }>("/mixed_people/api_search", {
      q_organization_domains_list: p.domains.slice(0, 1000), person_titles: p.titles, person_seniorities: p.seniorities, page: p.page ?? 1, per_page: 100,
    });
    // api_search returns no emails/phones (0 credits) — enrichment is a separate, credited step
    return {
      creditsUsed: 0,
      people: (r.people ?? []).map((x) => {
        const org = (x.organization ?? {}) as Record<string, unknown>;
        return {
          providerId: String(x.id), firstName: (x.first_name as string) ?? null, lastName: (x.last_name as string) ?? null, fullName: (x.name as string) ?? null,
          title: (x.title as string) ?? null, seniority: (x.seniority as string) ?? null, departments: (x.departments as string[]) ?? [],
          linkedinUrl: (x.linkedin_url as string) ?? null, companyDomain: normalizeDomain((org.primary_domain as string) ?? (org.website_url as string)),
          companyProviderId: (x.organization_id as string) ?? (org.id as string) ?? null, email: null, emailStatus: null, raw: x,
        };
      }),
    };
  }
  async enrichPerson(p: FoundPerson) {
    const r = await this.post<{ person?: Record<string, unknown> | null }>("/people/match", { id: p.providerId, domain: p.companyDomain ?? undefined, reveal_personal_emails: false });
    const x = r.person;
    if (!x) return { person: null, creditsUsed: 0 };
    return {
      creditsUsed: x.email ? 1 : 0,
      person: { ...p, firstName: (x.first_name as string) ?? p.firstName, lastName: (x.last_name as string) ?? p.lastName, title: (x.title as string) ?? p.title,
        seniority: (x.seniority as string) ?? p.seniority, linkedinUrl: (x.linkedin_url as string) ?? p.linkedinUrl, email: (x.email as string) ?? null,
        emailStatus: (x.email_status as string) ?? null, raw: x },
    };
  }
}

// ------------------------------------------------------------------ Prospeo
const PROSPEO = "https://api.prospeo.io";
const PROSPEO_HEADCOUNT = ["1-10", "11-20", "21-50", "51-100", "101-200", "201-500", "501-1000", "1001-2000", "2001-5000", "5001-10000", "10000+"];
export class ProspeoProvider implements DiscoveryProvider {
  name = "prospeo" as const;
  constructor(private key: string) {}
  private async post<T>(path: string, body: unknown, group: "search" | "enrich"): Promise<T> {
    await throttle(`prospeo:${group}`, group === "search" ? 2100 : 250); // Starter: search 30/min, enrich 5/s
    return fetchJson<T>(`${PROSPEO}${path}`, { method: "POST", headers: { "X-KEY": this.key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  accountInfo() {
    return fetchJson<{ error: boolean; response: { current_plan: string; remaining_credits: number; used_credits: number } }>(`${PROSPEO}/account-information`, { headers: { "X-KEY": this.key } });
  }
  private companyFilters(f: DiscoveryFilters) {
    const filters: Record<string, unknown> = {};
    if (f.countries?.length) filters.company_location_search = { include: f.countries };
    if (f.industries?.length) filters.company_industry = { include: f.industries };
    if (f.employeeMin != null || f.employeeMax != null) filters.company_headcount_custom = { min: f.employeeMin ?? 1, max: f.employeeMax ?? 999999 };
    if (f.excludeDomains?.length) filters["company.websites"] = { exclude: f.excludeDomains.slice(0, 500) };
    if (f.lookalikeOf?.providerIds?.length || f.lookalikeOf?.icpText) {
      filters.company_lookalike = { ...(f.lookalikeOf.providerIds?.length ? { company_oids: f.lookalikeOf.providerIds.slice(0, 10) } : {}), ...(f.lookalikeOf.icpText ? { icp_text: f.lookalikeOf.icpText.slice(0, 5000) } : {}) };
    }
    return filters;
  }
  async searchCompanies(f: DiscoveryFilters, page: number) {
    const r = await this.post<{ error: boolean; error_code?: string; free?: boolean; results?: Array<{ company: Record<string, unknown> }>; pagination?: { total_page?: number } }>("/search-company", { page, filters: this.companyFilters(f) }, "search")
      .catch((e) => { if (String(e).includes("NO_RESULTS")) return { error: false, free: true, results: [] as Array<{ company: Record<string, unknown> }>, pagination: { total_page: 0 } }; throw e; });
    return {
      companies: (r.results ?? []).map(({ company: c }) => ({
        providerId: String(c.company_id ?? c.id ?? ""), name: (c.name as string) ?? null, domain: normalizeDomain((c.domain as string) ?? (c.website as string)),
        website: (c.website as string) ?? null, industry: (c.industry as string) ?? null,
        country: ((c.location as Record<string, unknown>)?.country as string) ?? null, city: ((c.location as Record<string, unknown>)?.city as string) ?? null,
        employeeCount: (c.employee_count as number) ?? null, linkedinUrl: (c.linkedin_url as string) ?? null, keywords: (c.keywords as string[]) ?? [], raw: c,
      })),
      totalPages: r.pagination?.total_page ?? null, creditsUsed: r.free || !(r.results ?? []).length ? 0 : 1,
    };
  }
  async searchPeople(p: { domains: string[]; titles?: string[]; seniorities?: string[]; perCompany?: number; page?: number }) {
    const filters: Record<string, unknown> = { "company.websites": { include: p.domains.slice(0, 500) } };
    if (p.titles?.length) filters.person_job_title = { include: p.titles, match_mode: "SIMILAR" };
    if (p.seniorities?.length) filters.person_seniority = { include: p.seniorities };
    if (p.perCompany) filters.max_person_per_company = Math.min(100, p.perCompany * 2);
    const r = await this.post<{ free?: boolean; results?: Array<{ person: Record<string, unknown>; company: Record<string, unknown> }> }>("/search-person", { page: p.page ?? 1, filters }, "search")
      .catch((e) => { if (String(e).includes("NO_RESULTS")) return { free: true, results: [] as Array<{ person: Record<string, unknown>; company: Record<string, unknown> }> }; throw e; });
    return {
      creditsUsed: r.free || !(r.results ?? []).length ? 0 : 1,
      people: (r.results ?? []).map(({ person: x, company: c }) => ({
        providerId: String(x.person_id), firstName: (x.first_name as string) ?? null, lastName: (x.last_name as string) ?? null, fullName: (x.full_name as string) ?? null,
        title: (x.current_job_title as string) ?? null, seniority: (x.seniority as string) ?? null, departments: (x.departments as string[]) ?? [],
        linkedinUrl: (x.linkedin_url as string) ?? null, companyDomain: normalizeDomain((c?.domain as string) ?? (c?.website as string)),
        companyProviderId: (c?.company_id as string) ?? null, email: null, emailStatus: null, raw: { person: x, company: c },
      })),
    };
  }
  async enrichPerson(p: FoundPerson) {
    const r = await this.post<{ error: boolean; free_enrichment?: boolean; person?: Record<string, unknown> }>("/enrich-person", { only_verified_email: true, enrich_mobile: false, data: { person_id: p.providerId } }, "enrich")
      .catch((e) => { if (String(e).includes("NO_MATCH")) return { error: true, free_enrichment: false, person: undefined }; throw e; });
    const x = r.person;
    if (!x) return { person: null, creditsUsed: 0 };
    const em = (x.email ?? {}) as { email?: string; status?: string; revealed?: boolean };
    return {
      creditsUsed: r.free_enrichment ? 0 : em.revealed ? 1 : 0,
      person: { ...p, email: em.revealed ? em.email ?? null : null, emailStatus: em.status ? em.status.toLowerCase() : null, raw: x },
    };
  }
}

/** Persona heuristics: decision maker / end user / internal champion (transparent keyword rules). */
export function classifyPersona(title: string | null, seniority: string | null): "decision_maker" | "end_user" | "internal_champion" | "unknown" {
  const t = `${title ?? ""} ${seniority ?? ""}`.toLocaleLowerCase("tr");
  if (!t.trim()) return "unknown";
  if (/(owner|founder|ceo|c-suite|c_suite|genel müdür|kurucu|sahibi|yönetim kurulu|chief|president|managing director|partner|ortak)/.test(t)) return "decision_maker";
  if (/(director|direktör|head|vp|vice president|müdür|manager)/.test(t)) return /(e-?commerce|e-ticaret|marketing|pazarlama|export|ihracat|sales|satış|growth|crm|digital|dijital)/.test(t) ? "internal_champion" : "decision_maker";
  if (/(specialist|uzman|executive|sorumlu|coordinator|koordinatör|assistant|asistan|associate|temsilci)/.test(t)) return "end_user";
  return "unknown";
}
