/**
 * Deterministic Apollo UI URL generator (no Apollo API key needed).
 * The LLM never writes URLs — it only proposes structured filters, which are validated and built here.
 *
 * Rules (docs/apollo-url-rules.md):
 * - single line, no spaces, hash routing `https://app.apollo.io/#/people?...` or `#/companies?...`
 * - array params repeat as `key[]=value` with literal `[]`
 * - values: UTF-8 percent-encoding, space → %20, comma → %2C, no double encoding
 * - duplicates/empties removed, unsupported params never emitted, people-only filters never on company URLs
 * - same filters (same order) ⇒ same URL; values are de-duplicated, order kept as in docs/apollo-url-rules.md
 */
import { ApolloFiltersSchema, type ApolloFilters, type ApolloFiltersInput, EMPLOYEE_RANGE_VALUES } from "./schema";
import { fold } from "../text";

export const APOLLO_BASE = "https://app.apollo.io/#/";
export const LEADMASH_URL = "https://www.leadmash.io/";

/** Filters that only make sense for people search. */
const PEOPLE_ONLY = new Set(["personLocations", "personTitles", "personNotTitles", "personSeniorities", "contactEmailStatusV2", "contactEmailExcludeCatchAll"]);

/** Fixed parameter order, as in docs/apollo-url-rules.md examples (people template). */
const ARRAY_PARAMS: Array<keyof ApolloFilters> = [
  "personTitles", "personNotTitles", "personSeniorities", "personLocations", "organizationLocations",
  "organizationNumEmployeesRanges", "currentlyUsingAnyOfTechnologyUids", "qOrganizationKeywordTags",
  "includedOrganizationKeywordFields", "contactEmailStatusV2",
];

/** Decode once if the value is already percent-encoded (prevents %2520 style double encoding). */
export function decodeIfEncoded(v: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(v)) return v;
  try { return decodeURIComponent(v); } catch { return v; }
}

/** UTF-8 percent-encoding; encodeURIComponent already yields %20 for spaces and %2C for commas. */
export function encodeValue(v: string): string {
  return encodeURIComponent(decodeIfEncoded(v.normalize("NFC").trim()));
}

/** Trim, decode, de-duplicate (case-insensitive) while KEEPING the given order (deterministic for the same input). */
function uniq(values: string[], caseInsensitive = true): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    const v = decodeIfEncoded(raw).normalize("NFC").replace(/\s+/g, " ").trim();
    if (!v) continue;
    const key = caseInsensitive ? fold(v) : v;
    if (!seen.has(key)) seen.set(key, v);
  }
  return [...seen.values()];
}

/** Apollo stores Turkish city names in English spelling: "İstanbul, Turkey" → "Istanbul, Turkey". Country "Türkiye" stays. */
const TR_MAP: Record<string, string> = { "ç": "c", "Ç": "C", "ğ": "g", "Ğ": "G", "ı": "i", "İ": "I", "ö": "o", "Ö": "O", "ş": "s", "Ş": "S", "ü": "u", "Ü": "U" };
export function normalizeLocation(loc: string): string {
  const m = loc.match(/^(.+?),\s*(Turkey|Türkiye)$/i);
  if (!m) return loc;
  return `${m[1].replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_MAP[c])}, Turkey`;
}

/** Normalizes (validate + dedupe + sort + strip incompatible) — the canonical filter form. */
export function canonicalize(input: ApolloFiltersInput): ApolloFilters {
  const f = ApolloFiltersSchema.parse(input);
  const out: ApolloFilters = { ...f };
  for (const k of ARRAY_PARAMS) {
    (out as Record<string, unknown>)[k] = uniq((f[k] as string[]) ?? [], k !== "currentlyUsingAnyOfTechnologyUids");
  }
  out.personLocations = uniq(out.personLocations.map(normalizeLocation));
  out.organizationLocations = uniq(out.organizationLocations.map(normalizeLocation));
  // keep employee ranges in Apollo bucket order rather than alphabetical
  out.organizationNumEmployeesRanges = EMPLOYEE_RANGE_VALUES.filter((r) => f.organizationNumEmployeesRanges.includes(r));
  out.postImportTechnologies = uniq(f.postImportTechnologies);
  if (out.searchType === "companies") {
    for (const k of PEOPLE_ONLY) {
      if (k === "contactEmailExcludeCatchAll") out.contactEmailExcludeCatchAll = false;
      else (out as Record<string, unknown>)[k] = [];
    }
  }
  return out;
}

export function buildApolloUrl(input: ApolloFiltersInput): string {
  const f = canonicalize(input);
  const parts: string[] = ["page=1"];
  if (f.searchType === "people") parts.push("sortByField=recommendations_score", "sortAscending=false");
  for (const k of ARRAY_PARAMS) {
    if (k === "contactEmailStatusV2") {
      if (f.revenueMin != null) parts.push(`revenueRange[min]=${f.revenueMin}`);
      if (f.revenueMax != null) parts.push(`revenueRange[max]=${f.revenueMax}`);
    }
    for (const v of f[k] as string[]) parts.push(`${k}[]=${encodeValue(v)}`);
  }
  if (f.searchType === "people" && f.contactEmailExcludeCatchAll) parts.push("contactEmailExcludeCatchAll=true");
  return `${APOLLO_BASE}${f.searchType}?${parts.join("&")}`;
}

/** Throws if the URL violates a generation rule (used in tests and before saving). */
export function assertValidApolloUrl(url: string) {
  if (/\s/.test(url)) throw new Error("URL contains whitespace");
  if (!/^https:\/\/app\.apollo\.io\/#\/(people|companies)\?page=1(&|$)/.test(url)) throw new Error("URL must start with https://app.apollo.io/#/people?page=1 or #/companies?page=1");
  if (/%25[0-9A-Fa-f]{2}/.test(url)) throw new Error("URL looks double-encoded");
  const isCompany = url.includes("#/companies?");
  for (const p of url.split("?")[1].split("&")) {
    const [k] = p.split("=");
    const base = k.replace(/\[\]$/, "").replace(/\[(min|max)\]$/, "");
    const allowed = ["page", "sortByField", "sortAscending", "revenueRange", ...ARRAY_PARAMS, "contactEmailExcludeCatchAll"];
    if (!allowed.includes(base)) throw new Error(`Unsupported parameter ${k}`);
    if (isCompany && PEOPLE_ONLY.has(base)) throw new Error(`People-only parameter ${k} on company search`);
  }
  return true;
}

/** Parses an Apollo URL (e.g. copied from the Apollo UI) back into filters. Unknown params are reported. */
export function parseApolloUrl(url: string): { filters: ApolloFilters; unknownParams: string[] } {
  const m = url.trim().match(/^https?:\/\/app\.apollo\.io\/#\/(people|companies)\?(.*)$/);
  if (!m) throw new Error("Not an Apollo people/companies URL");
  const raw: Record<string, unknown> = { searchType: m[1] };
  const unknownParams: string[] = [];
  for (const pair of m[2].split("&")) {
    if (!pair) continue;
    const idx = pair.indexOf("=");
    const key = decodeURIComponent(idx >= 0 ? pair.slice(0, idx) : pair);
    const val = idx >= 0 ? decodeURIComponent(pair.slice(idx + 1).replace(/\+/g, "%20")) : "";
    if (key.endsWith("[]")) {
      const k = key.slice(0, -2);
      if ((ARRAY_PARAMS as string[]).includes(k)) ((raw[k] as string[]) ??= []).push(val);
      else unknownParams.push(key);
    } else if (key === "revenueRange[min]") raw.revenueMin = Number(val);
    else if (key === "revenueRange[max]") raw.revenueMax = Number(val);
    else if (key === "contactEmailExcludeCatchAll") raw.contactEmailExcludeCatchAll = val === "true";
    else if (!["page", "sortByField", "sortAscending"].includes(key)) unknownParams.push(key);
  }
  return { filters: canonicalize(raw as ApolloFiltersInput), unknownParams };
}

/** Human-readable diff between two filter sets (for version history / expand-narrow). */
export function diffFilters(a: ApolloFilters, b: ApolloFilters): string[] {
  const out: string[] = [];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ApolloFilters>;
  for (const k of keys) {
    const va = a[k], vb = b[k];
    if (Array.isArray(va) && Array.isArray(vb)) {
      const add = vb.filter((x) => !va.includes(x as never)), rem = va.filter((x) => !vb.includes(x as never));
      if (add.length) out.push(`${k}: + ${add.join(", ")}`);
      if (rem.length) out.push(`${k}: − ${rem.join(", ")}`);
    } else if (va !== vb) out.push(`${k}: ${String(va)} → ${String(vb)}`);
  }
  return out;
}

/** Stable fingerprint for "same audience" detection (ignores email/sort details). */
export function audienceFingerprint(f: ApolloFilters, productId: string | null): string {
  const c = canonicalize(f);
  const set = (a: string[]) => [...a].map((x) => fold(x)).sort();
  return JSON.stringify([productId, c.searchType, set(c.personLocations), set(c.organizationLocations), set(c.personTitles), c.organizationNumEmployeesRanges, set(c.qOrganizationKeywordTags)]);
}
