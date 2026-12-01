import { normalizeDomain, normalizeEmail, isFreeMailDomain } from "../../normalize";
import {
  CAMPAIGN_STATUS, INTEREST_STATUS, LEAD_STATUS, VERIFICATION_STATUS,
  type InstantlyCampaign, type InstantlyCampaignAnalytics, type InstantlyLead,
} from "./types";

/** Extract {{variable}} names exactly as written (case preserved). */
export function extractVariables(text: string | null | undefined): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const m of text.matchAll(/\{\{\s*([A-Za-z0-9_À-ɏ.\-]+)\s*(?:\|[^}]*)?\}\}/g)) out.add(m[1]);
  return [...out];
}

export const CORE_LEAD_VARIABLES = new Set([
  "firstName", "lastName", "email", "companyName", "website", "phone", "personalization",
  "jobTitle", "sendingAccountFirstName", "sendingAccountLastName", "sendingAccountFullName",
  "accountSignature", "unsubscribe", "first_name", "last_name", "company_name",
]);

export function mapCampaign(c: InstantlyCampaign) {
  const steps = flattenSequences(c);
  const vars = new Set<string>();
  steps.forEach((s) => s.variables.forEach((v) => vars.add(v)));
  return {
    row: {
      provider: "instantly",
      external_id: c.id,
      name: c.name,
      status_code: c.status,
      status: CAMPAIGN_STATUS[c.status] ?? `unknown_${c.status}`,
      created_remote_at: c.timestamp_created ?? null,
      started_at: c.campaign_schedule?.start_date ?? null,
      sending_settings: {
        campaign_schedule: c.campaign_schedule ?? null,
        email_list: c.email_list ?? null,
        daily_limit: c.daily_limit ?? null,
        daily_max_leads: c.daily_max_leads ?? null,
        stop_on_reply: c.stop_on_reply ?? null,
        stop_on_auto_reply: c.stop_on_auto_reply ?? null,
        stop_for_company: c.stop_for_company ?? null,
        email_gap: c.email_gap ?? null,
        text_only: c.text_only ?? null,
        link_tracking: c.link_tracking ?? null,
        open_tracking: c.open_tracking ?? null,
      },
      personalization_variables: [...vars],
      raw: c as unknown as Record<string, unknown>,
      remote_state: "present",
    },
    steps,
  };
}

export function flattenSequences(c: InstantlyCampaign) {
  const out: Array<{
    sequence_index: number; step_index: number; variant_index: number; step_type: string | null;
    delay_days: number | null; subject: string | null; body: string | null; variables: string[];
  }> = [];
  (c.sequences ?? []).forEach((seq, si) => {
    (seq.steps ?? []).forEach((st, ti) => {
      (st.variants?.length ? st.variants : [{}]).forEach((v, vi) => {
        const unit = st.delay_unit ?? "days";
        const delayDays = st.delay == null ? null : unit === "minutes" ? st.delay / 1440 : unit === "hours" ? st.delay / 24 : st.delay;
        out.push({
          sequence_index: si, step_index: ti, variant_index: vi, step_type: st.type ?? "email",
          delay_days: delayDays, subject: v.subject ?? null, body: v.body ?? null,
          variables: [...new Set([...extractVariables(v.subject), ...extractVariables(v.body)])],
        });
      });
    });
  });
  return out;
}

/** Metrics: values the API does not return stay NULL ("unavailable"), never 0. */
export function mapAnalytics(a: InstantlyCampaignAnalytics, overview?: Record<string, number> | null) {
  const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);
  return {
    leads_count: num(a.leads_count),
    contacted_count: num(a.contacted_count),
    emails_sent_count: num(a.emails_sent_count),
    open_count: num(a.open_count_unique),
    // Instantly's reply_count_unique excludes automatic replies (they are counted separately)
    reply_count: num(a.reply_count_unique ?? a.reply_count),
    positive_reply_count: overview ? num(overview.total_interested) : null,
    negative_reply_count: null, // not exposed by analytics; derived from reply classification instead
    bounced_count: num(a.bounced_count),
    unsubscribed_count: num(a.unsubscribed_count),
    meetings_booked_count: overview ? num(overview.total_meeting_booked) : null,
    opportunities_count: num(a.total_opportunities),
    completed_count: num(a.completed_count),
    raw: { analytics: a, overview: overview ?? null },
  };
}

export function mapLead(l: InstantlyLead) {
  const email = normalizeEmail(l.email);
  const emailDomain = email ? email.split("@")[1] : null;
  const domain =
    normalizeDomain(l.company_domain) ??
    normalizeDomain(l.website) ??
    (emailDomain && !isFreeMailDomain(emailDomain) ? emailDomain : null);
  const payload = (l.payload ?? {}) as Record<string, unknown>;
  return {
    email,
    domain,
    contact: {
      first_name: l.first_name ?? null,
      last_name: l.last_name ?? null,
      full_name: [l.first_name, l.last_name].filter(Boolean).join(" ") || null,
      job_title: l.job_title ?? (payload.jobTitle as string) ?? null,
      phone: l.phone ?? null,
      primary_email: email,
    },
    company: {
      domain,
      legal_name: l.company_name ?? null,
      website: l.website ?? (domain ? `https://${domain}` : null),
    },
    membership: {
      external_lead_id: l.id,
      email,
      status_code: l.status ?? null,
      status: l.status != null ? LEAD_STATUS[l.status] ?? `unknown_${l.status}` : null,
      interest_status_code: l.lt_interest_status ?? null,
      interest_status: l.lt_interest_status != null ? INTEREST_STATUS[l.lt_interest_status] ?? `custom_${l.lt_interest_status}` : null,
      verification_status: l.verification_status != null ? VERIFICATION_STATUS[l.verification_status] ?? String(l.verification_status) : null,
      custom_variables: payload,
      email_open_count: l.email_open_count ?? null,
      email_reply_count: l.email_reply_count ?? null,
      email_click_count: l.email_click_count ?? null,
      last_contacted_at: l.timestamp_last_contact ?? null,
      last_replied_at: l.timestamp_last_reply ?? null,
      created_remote_at: l.timestamp_created ?? null,
      raw: l as unknown as Record<string, unknown>,
    },
  };
}

/** Map an interest status to our sales pipeline stage (positive reply != closed won). */
export function interestToStage(code: number | null | undefined): string | null {
  switch (code) {
    case 1: return "interested";
    case 2: return "meeting_booked";
    case 3: return "demo_completed";
    case 4: return "closed_won"; // explicitly marked "Won" by the user in Instantly
    case -3: return "closed_lost";
    default: return null;
  }
}
