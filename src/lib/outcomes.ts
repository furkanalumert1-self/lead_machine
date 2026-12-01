import type { SupabaseClient } from "@supabase/supabase-js";
import type { OutcomeRow } from "./analytics";
import { POSITIVE_CATEGORIES } from "./replies/classify";

const MEETING_STAGES = ["meeting_booked", "demo_completed", "proposal_sent", "closed_won"];

/**
 * Builds one outcome row per campaign membership. Dimensions come from company/contact data.
 * NOTE: signals researched *after* the campaign are not attributed to the campaign's moment in time
 * (personalization_signal dimension only uses research done before the lead was contacted).
 */
export async function loadOutcomeRows(sb: SupabaseClient, ws: string, f: { productId?: string; campaignId?: string; campaignIds?: string[]; contactedSince?: string } = {}): Promise<OutcomeRow[]> {
  const rows: OutcomeRow[] = [];
  let from = 0;
  for (;;) {
    let q = sb.from("campaign_leads").select("id, contact_id, company_id, campaign_id, status, email_reply_count, last_contacted_at, interest_status, campaigns(name, product_id, created_remote_at), contacts(job_title, seniority, lead_source, segment), companies(industry, category, country, employee_range, technologies)")
      .eq("workspace_id", ws).range(from, from + 999);
    if (f.campaignId) q = q.eq("campaign_id", f.campaignId);
    if (f.campaignIds?.length) q = q.in("campaign_id", f.campaignIds);
    if (f.contactedSince) q = q.gte("last_contacted_at", f.contactedSince);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    const contactIds = data.map((d) => d.contact_id).filter(Boolean);
    const { data: opps } = contactIds.length ? await sb.from("sales_opportunities").select("contact_id, stage").in("contact_id", contactIds) : { data: [] };
    const { data: reps } = contactIds.length ? await sb.from("replies").select("contact_id, campaign_id, current_category, is_auto_reply").in("contact_id", contactIds) : { data: [] };
    for (const d of data) {
      const camp = d.campaigns as unknown as { name: string; product_id: string | null } | null;
      if (f.productId && camp?.product_id && camp.product_id !== f.productId) continue;
      const co = d.companies as unknown as { industry: string | null; category: string | null; country: string | null; employee_range: string | null; technologies: string[] } | null;
      const ct = d.contacts as unknown as { job_title: string | null; seniority: string | null; lead_source: string | null; segment: string | null } | null;
      const opp = (opps ?? []).find((o) => o.contact_id === d.contact_id);
      const human = (reps ?? []).filter((r) => r.contact_id === d.contact_id && (!r.campaign_id || r.campaign_id === d.campaign_id) && !r.is_auto_reply);
      const positive = human.some((r) => POSITIVE_CATEGORIES.includes(r.current_category)) || ["interested", "meeting_booked", "meeting_completed", "won"].includes(d.interest_status ?? "");
      rows.push({
        contacted: !!d.last_contacted_at || (d.status != null && d.status !== "active"),
        replied: human.length > 0 || (d.email_reply_count ?? 0) > 0,
        positive,
        meeting: MEETING_STAGES.includes(opp?.stage ?? "") || ["meeting_booked", "meeting_completed"].includes(d.interest_status ?? ""),
        won: opp?.stage === "closed_won",
        lost: opp?.stage === "closed_lost",
        bounced: d.status === "bounced",
        dims: {
          campaign: camp?.name ?? null, industry: co?.category ?? co?.industry ?? null, country: co?.country ?? null, employee_range: co?.employee_range ?? null,
          job_title: ct?.job_title ?? null, seniority: ct?.seniority ?? null, lead_source: ct?.lead_source ?? null, segment: ct?.segment ?? null,
          technology: co?.technologies?.[0] ?? null,
        },
      });
    }
    if (data.length < 1000) break;
    from += 1000;
  }
  return rows;
}
