/**
 * Apollo search filters (UI URL parameters, NOT the Apollo API). Validated with Zod.
 * Parameter names follow docs/apollo-url-rules.md.
 */
import { z } from "zod";

export const SENIORITIES = ["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager", "senior", "entry", "intern"] as const;

/** Apollo employee buckets → URL value ("min,max"; last bucket open-ended). */
export const EMPLOYEE_RANGES = [
  { label: "1–10", value: "1,10" }, { label: "11–20", value: "11,20" }, { label: "21–50", value: "21,50" },
  { label: "51–100", value: "51,100" }, { label: "101–200", value: "101,200" }, { label: "201–500", value: "201,500" },
  { label: "501–1000", value: "501,1000" }, { label: "1001–2000", value: "1001,2000" }, { label: "2001–5000", value: "2001,5000" },
  { label: "5001–10000", value: "5001,10000" }, { label: "10001+", value: "10001,1000000" },
] as const;
export const EMPLOYEE_RANGE_VALUES = EMPLOYEE_RANGES.map((r) => r.value) as unknown as [string, ...string[]];

export const KEYWORD_FIELDS = ["tags", "name", "seo_description", "social_media_description"] as const;
/** Doc values. Defaults use only verified (+ likely_to_engage in Türkiye); unverified/unavailable only if chosen manually. */
export const EMAIL_STATUSES = ["verified", "likely_to_engage", "unverified", "unavailable"] as const;

/**
 * Technology UIDs that are known Apollo UIDs (from the reference doc examples).
 * The AI must never add UIDs outside this list; users may add others manually (flagged as unverified).
 */
export const VERIFIED_TECH_UIDS = ["shopify", "wordpress_org", "hubspot", "stripe"] as const;

/** Platforms common in Türkiye whose Apollo UID is NOT verified → post-import (Apify) filters instead. */
export const POST_IMPORT_TECHNOLOGIES = ["ikas", "Ticimax", "IdeaSoft", "T-Soft", "WooCommerce", "Magento", "BigCommerce", "Salesforce Commerce Cloud", "Shopify"] as const;

const str = z.string().trim().min(1).max(200);
// empty / whitespace-only entries are dropped, never sent to Apollo
const list = z.preprocess((v) => (Array.isArray(v) ? v.filter((x) => typeof x !== "string" || x.trim() !== "") : v), z.array(str).max(200).default([]));

export const ApolloFiltersSchema = z.object({
  searchType: z.enum(["people", "companies"]).default("people"),
  personLocations: list,
  organizationLocations: list,
  personTitles: list,
  personNotTitles: list,
  personSeniorities: z.array(z.enum(SENIORITIES)).default([]),
  // legacy "10001" (open bucket) is accepted and mapped to the documented "10001,1000000"
  organizationNumEmployeesRanges: z.preprocess((v) => (Array.isArray(v) ? v.map((x) => (x === "10001" ? "10001,1000000" : x)) : v), z.array(z.enum(EMPLOYEE_RANGE_VALUES)).default([])),
  qOrganizationKeywordTags: list,
  includedOrganizationKeywordFields: z.array(z.enum(KEYWORD_FIELDS)).default([]),
  currentlyUsingAnyOfTechnologyUids: z.array(z.string().trim().regex(/^[a-z0-9_.\-]+$/i, "technology UID: letters, digits, _ . - only").max(100)).default([]),
  revenueMin: z.number().int().nonnegative().nullable().default(null),
  revenueMax: z.number().int().nonnegative().nullable().default(null),
  contactEmailStatusV2: z.array(z.enum(EMAIL_STATUSES)).default([]),
  contactEmailExcludeCatchAll: z.boolean().default(false),
  /** Not URL parameters: applied after import via Apify research (e.g. ikas, Ticimax). */
  postImportTechnologies: list,
}).superRefine((f, ctx) => {
  if (f.revenueMin != null && f.revenueMax != null && f.revenueMin > f.revenueMax) {
    ctx.addIssue({ code: "custom", message: "revenueMin must be ≤ revenueMax", path: ["revenueMin"] });
  }
});

export type ApolloFilters = z.infer<typeof ApolloFiltersSchema>;
export type ApolloFiltersInput = z.input<typeof ApolloFiltersSchema>;

/** Per-filter explanation shown in the UI (from AI or rules). */
export type FilterExplanation = Partial<Record<keyof ApolloFilters | "country" | "suitability", string>>;

export function emptyFilters(searchType: "people" | "companies" = "people"): ApolloFilters {
  return ApolloFiltersSchema.parse({ searchType });
}
