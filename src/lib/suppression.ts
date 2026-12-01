import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDomain, normalizeEmail } from "./normalize";

export type SuppressionReason =
  | "customer" | "open_opportunity" | "unsubscribe" | "do_not_contact" | "competitor"
  | "hard_bounce" | "blacklist" | "cooldown" | "closed_lost" | "churned" | "other";

/** Reasons that no user approval can override. */
export const MANDATORY_REASONS: SuppressionReason[] = ["unsubscribe", "hard_bounce", "do_not_contact"];

export async function addSuppression(sb: SupabaseClient, ws: string, s: {
  level: "email" | "domain" | "company"; value: string; reason: SuppressionReason; mandatory?: boolean;
  productId?: string | null; expiresAt?: string | null; source?: string; listId?: string | null;
}) {
  const value = s.level === "email" ? normalizeEmail(s.value) : s.level === "domain" ? normalizeDomain(s.value) : s.value;
  if (!value) return;
  const { error } = await sb.from("suppression_records").insert({
    workspace_id: ws, level: s.level, value, reason: s.reason,
    is_mandatory: s.mandatory ?? MANDATORY_REASONS.includes(s.reason),
    product_id: s.productId ?? null, expires_at: s.expiresAt ?? null, source: s.source ?? null, exclusion_list_id: s.listId ?? null,
  });
  if (error && error.code !== "23505") throw error;
}

export type SuppressionHit = { level: string; value: string; reason: string; mandatory: boolean };

/** Pure evaluation (unit-tested): which suppression records apply to this lead for this product? */
export function evaluateSuppression(
  lead: { email: string | null; domain: string | null; companyId: string | null },
  records: Array<{ level: string; value: string; reason: string; is_mandatory: boolean; product_id: string | null; expires_at: string | null }>,
  productId: string | null,
  now = new Date(),
): SuppressionHit[] {
  const email = normalizeEmail(lead.email);
  const domain = normalizeDomain(lead.domain);
  return records
    .filter((r) => !r.expires_at || new Date(r.expires_at) > now)
    .filter((r) => !r.product_id || r.product_id === productId)
    .filter((r) =>
      (r.level === "email" && email && r.value === email) ||
      (r.level === "domain" && domain && (r.value === domain || domain.endsWith("." + r.value))) ||
      (r.level === "company" && lead.companyId && r.value === lead.companyId))
    .map((r) => ({ level: r.level, value: r.value, reason: r.reason, mandatory: r.is_mandatory || MANDATORY_REASONS.includes(r.reason as SuppressionReason) }));
}

export async function loadSuppressionsFor(sb: SupabaseClient, ws: string, values: string[]) {
  const out: Array<{ level: string; value: string; reason: string; is_mandatory: boolean; product_id: string | null; expires_at: string | null }> = [];
  const uniq = [...new Set(values.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 300) {
    const { data, error } = await sb.from("suppression_records").select("level, value, reason, is_mandatory, product_id, expires_at").eq("workspace_id", ws).in("value", uniq.slice(i, i + 300));
    if (error) throw error;
    out.push(...(data ?? []));
  }
  return out;
}
