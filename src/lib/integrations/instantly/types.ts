// Types follow the official Instantly API V2 reference (developer.instantly.ai), verified 2026-12-01.

export type Paged<T> = { items: T[]; next_starting_after?: string | null };

export type InstantlyVariant = { subject?: string; body?: string; v_disabled?: boolean };
export type InstantlyStep = { type?: string; delay?: number; delay_unit?: string; variants?: InstantlyVariant[] };
export type InstantlySequence = { steps?: InstantlyStep[] };

export type InstantlyCampaign = {
  id: string;
  name: string;
  status: number;
  timestamp_created?: string;
  timestamp_updated?: string;
  campaign_schedule?: { start_date?: string | null; end_date?: string | null; schedules?: unknown[] };
  sequences?: InstantlySequence[];
  email_list?: string[];
  daily_limit?: number | null;
  daily_max_leads?: number | null;
  stop_on_reply?: boolean;
  stop_on_auto_reply?: boolean;
  stop_for_company?: boolean;
  email_gap?: number | null;
  text_only?: boolean;
  link_tracking?: boolean;
  open_tracking?: boolean;
  core_variables?: Record<string, unknown> | null;
  custom_variables?: Record<string, unknown> | null;
  [k: string]: unknown;
};

export type InstantlyCampaignAnalytics = {
  campaign_id: string;
  campaign_name?: string;
  campaign_status?: number;
  leads_count?: number;
  contacted_count?: number;
  emails_sent_count?: number;
  open_count_unique?: number;
  reply_count?: number;
  reply_count_unique?: number;
  reply_count_automatic_unique?: number;
  bounced_count?: number;
  unsubscribed_count?: number;
  completed_count?: number;
  total_opportunities?: number;
  total_opportunity_value?: number;
  [k: string]: unknown;
};

export type InstantlyLead = {
  id: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  company_domain?: string | null;
  website?: string | null;
  job_title?: string | null;
  phone?: string | null;
  personalization?: string | null;
  campaign?: string | null;
  status?: number;
  lt_interest_status?: number | null;
  verification_status?: number | null;
  email_open_count?: number;
  email_reply_count?: number;
  email_click_count?: number;
  timestamp_created?: string;
  timestamp_last_contact?: string | null;
  timestamp_last_reply?: string | null;
  payload?: Record<string, string | number | boolean | null> | null;
  [k: string]: unknown;
};

export type InstantlyEmail = {
  id: string;
  timestamp_email?: string;
  timestamp_created?: string;
  subject?: string;
  from_address_email?: string;
  to_address_email_list?: string;
  body?: { text?: string; html?: string };
  campaign_id?: string | null;
  lead?: string | null;
  lead_id?: string | null;
  eaccount?: string;
  ue_type?: number;
  is_auto_reply?: number;
  i_status?: number | null;
  ai_interest_value?: number | null;
  thread_id?: string;
  content_preview?: string;
  [k: string]: unknown;
};

export type AddLeadsBody = {
  campaign_id: string;
  leads: Array<{
    email: string;
    first_name?: string | null;
    last_name?: string | null;
    company_name?: string | null;
    website?: string | null;
    job_title?: string | null;
    phone?: string | null;
    personalization?: string | null;
    custom_variables?: Record<string, string | number | boolean | null>;
  }>;
  skip_if_in_workspace?: boolean;
  skip_if_in_campaign?: boolean;
  verify_leads_on_import?: boolean;
  idempotency_key?: string;
};

export type AddLeadsResponse = {
  status?: string;
  total_sent?: number;
  leads_uploaded?: number;
  in_blocklist?: number;
  duplicated_leads?: number;
  skipped_count?: number;
  invalid_email_count?: number;
  incomplete_count?: number;
  duplicate_email_count?: number;
  remaining_in_plan?: number;
  created_leads?: Array<{ index: number; id: string; email?: string }>;
};

export const CAMPAIGN_STATUS: Record<number, string> = {
  0: "draft", 1: "active", 2: "paused", 3: "completed", 4: "running_subsequences",
  [-99]: "account_suspended", [-1]: "accounts_unhealthy", [-2]: "bounce_protect",
};

export const LEAD_STATUS: Record<number, string> = {
  1: "active", 2: "paused", 3: "completed", [-1]: "bounced", [-2]: "unsubscribed", [-3]: "skipped",
};

export const INTEREST_STATUS: Record<number, string> = {
  0: "out_of_office", 1: "interested", 2: "meeting_booked", 3: "meeting_completed", 4: "won",
  [-1]: "not_interested", [-2]: "wrong_person", [-3]: "lost", [-4]: "no_show",
};

export const VERIFICATION_STATUS: Record<number, string> = {
  0: "not_verified", 1: "verified", 11: "pending", 12: "pending_verification_job",
  [-1]: "invalid", [-2]: "risky", [-3]: "catch_all", [-4]: "job_change",
};
