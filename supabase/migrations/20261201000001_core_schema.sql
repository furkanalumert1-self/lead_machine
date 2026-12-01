-- =====================================================================
-- Callypso Lead Intelligence — core schema
-- Tenant model: every business row carries workspace_id; RLS restricts
-- access to members of that workspace. Background workers use the
-- service role key (bypasses RLS) and always filter by workspace_id.
-- =====================================================================

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Workspaces & users
-- ---------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_language text not null default 'tr' check (default_language in ('tr','en')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- "users" = profile row mirroring auth.users
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email citext,
  full_name text,
  locale text not null default 'tr' check (locale in ('tr','en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','member','viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members(user_id);

create or replace function public.is_workspace_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
  );
$$;

-- New auth user -> profile + personal workspace
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  insert into public.users(id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', null))
  on conflict (id) do nothing;

  insert into public.workspaces(name) values ('Callypso') returning id into ws;
  insert into public.workspace_members(workspace_id, user_id, role) values (ws, new.id, 'owner');
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Products (Callypso Engage, OmniExport, GeoAdra, ...)
-- ---------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null,
  name text not null,
  description text,
  -- which signal ruleset to use: ecommerce | export | geo | generic
  research_profile text not null default 'generic',
  -- scoring weights & segment thresholds (product specific, editable)
  scoring_config jsonb not null default '{
    "weights": {"icp_fit":30,"buying_signals":25,"product_relevance":20,"contact_quality":15,"research_confidence":10},
    "segments": {"A":75,"B":50}
  }'::jsonb,
  personalization_variables text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

-- ---------------------------------------------------------------------
-- Integration connections (secrets live in env vars, never here)
-- ---------------------------------------------------------------------
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('instantly','apify','apollo','prospeo','leadmash','llm','email_verifier')),
  enabled boolean not null default true,
  status text not null default 'not_connected' check (status in ('not_connected','connected','error','disabled')),
  last_checked_at timestamptz,
  last_error text,
  settings jsonb not null default '{}'::jsonb,  -- non-secret settings (sync intervals, actor ids, ...)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider)
);

-- ---------------------------------------------------------------------
-- Companies & contacts
-- ---------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  domain text,                       -- normalized (lowercase, no www, no scheme)
  legal_name text,
  brand_name text,
  brand_name_confidence numeric(4,3),
  website text,
  industry text,
  sub_industry text,
  category text,                     -- validated product category
  category_confidence numeric(4,3),
  category_status text not null default 'unverified' check (category_status in ('unverified','verified','requires_review','manual')),
  country text,
  city text,
  employee_count int,
  employee_range text,
  revenue_range text,
  business_model text,               -- b2b | b2c | b2b2c | unknown
  technologies text[] not null default '{}',
  linkedin_url text,
  provider_ids jsonb not null default '{}'::jsonb, -- {"apollo":"..","prospeo":".."}
  research_status text not null default 'pending' check (research_status in ('pending','queued','in_progress','completed','incomplete','failed','skipped')),
  last_researched_at timestamptz,
  field_sources jsonb not null default '{}'::jsonb, -- {"industry":{"source":"apollo","verified_at":"..","confidence":0.8}}
  custom_fields jsonb not null default '{}'::jsonb,
  sales_stage text,                  -- denormalized best stage from sales_opportunities
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index companies_ws_domain_uq on public.companies(workspace_id, domain);
create index on public.companies(workspace_id, research_status);
create index on public.companies(workspace_id, industry);
create index on public.companies(workspace_id, country);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  first_name text,
  last_name text,
  full_name text,
  salutation text not null default 'unknown' check (salutation in ('bey','hanim','mr','ms','unknown')),
  job_title text,
  seniority text,
  department text,
  persona_role text check (persona_role in ('decision_maker','end_user','internal_champion','unknown')),
  primary_email citext,
  phone text,
  linkedin_url text,                 -- normalized
  provider_ids jsonb not null default '{}'::jsonb,
  lead_source text,
  source_campaign_id uuid,
  assigned_product_id uuid references public.products(id) on delete set null,
  lead_score int,
  segment text check (segment in ('A','B','C')),
  segment_manual boolean not null default false,
  research_status text not null default 'pending',
  personalization_status text not null default 'pending' check (personalization_status in ('pending','generated','needs_research','manual','approved')),
  reply_status text not null default 'none',
  last_contacted_at timestamptz,
  employment_verified_at timestamptz,
  field_sources jsonb not null default '{}'::jsonb,
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index contacts_ws_email_uq on public.contacts(workspace_id, primary_email);
create unique index contacts_ws_linkedin_uq on public.contacts(workspace_id, linkedin_url);
create index on public.contacts(workspace_id, company_id);
create index on public.contacts(workspace_id, segment);
create index on public.contacts(workspace_id, lead_score desc);

create table public.contact_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  email citext not null,
  is_primary boolean not null default false,
  verification_status text not null default 'unverified',  -- provider's raw value
  verification_provider text,
  verified_at timestamptz,
  source text,
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

-- ---------------------------------------------------------------------
-- Lead sources & raw source records (provenance, nothing lost)
-- ---------------------------------------------------------------------
create table public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('instantly','apollo','prospeo','leadmash','apify','csv','xlsx','manual_domains','manual')),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.source_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_source_id uuid references public.lead_sources(id) on delete set null,
  provider text not null,
  provider_record_id text,
  entity_type text not null check (entity_type in ('company','contact','lead')),
  company_id uuid references public.companies(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  raw jsonb not null,
  fetched_at timestamptz not null default now()
);
create index on public.source_records(workspace_id, provider, provider_record_id);
create index on public.source_records(contact_id);
create index on public.source_records(company_id);

-- ---------------------------------------------------------------------
-- Campaigns (Instantly archive)
-- ---------------------------------------------------------------------
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null default 'instantly',
  external_id text,                     -- Instantly campaign id
  name text not null,
  status_code int,                      -- raw Instantly status
  status text,                          -- normalized label
  product_id uuid references public.products(id) on delete set null,
  country text,
  industry text,
  language text,
  created_remote_at timestamptz,
  started_at timestamptz,
  sending_settings jsonb not null default '{}'::jsonb,   -- schedule, daily_limit, email_list...
  personalization_variables text[] not null default '{}',
  raw jsonb not null default '{}'::jsonb,
  remote_state text not null default 'present' check (remote_state in ('present','deleted_remotely','local_only')),
  local_archived boolean not null default false,
  sync_status text not null default 'never' check (sync_status in ('never','queued','running','ok','error','partial')),
  sync_error text,
  last_synced_at timestamptz,
  leads_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index campaigns_ws_ext_uq on public.campaigns(workspace_id, provider, external_id);

create table public.campaign_sequences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  sequence_index int not null default 0,
  step_index int not null,
  variant_index int not null default 0,
  step_type text,
  delay_days numeric,
  subject text,
  body text,
  is_follow_up boolean generated always as (step_index > 0) stored,
  variables text[] not null default '{}',
  captured_at timestamptz not null default now(),
  version int not null default 1,
  is_current boolean not null default true
);
create index on public.campaign_sequences(campaign_id, is_current);

-- Campaign membership (versionable: one row per contact per campaign)
create table public.campaign_leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  external_lead_id text,
  email citext,
  status_code int,
  status text,
  interest_status_code int,
  interest_status text,
  verification_status text,
  custom_variables jsonb not null default '{}'::jsonb,   -- original case preserved
  email_open_count int,
  email_reply_count int,
  email_click_count int,
  last_contacted_at timestamptz,
  last_replied_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  added_by_app boolean not null default false,
  push_idempotency_key text,
  created_remote_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index campaign_leads_ext_uq on public.campaign_leads(campaign_id, external_lead_id);
create unique index campaign_leads_email_uq on public.campaign_leads(campaign_id, email);
create unique index campaign_leads_push_key_uq on public.campaign_leads(workspace_id, push_idempotency_key) where push_idempotency_key is not null;
create index on public.campaign_leads(workspace_id, contact_id);
create index on public.campaign_leads(workspace_id, email);

create table public.campaign_metrics (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- NULL = unavailable from API (never show as 0)
  leads_count int,
  contacted_count int,
  emails_sent_count int,
  open_count int,
  reply_count int,
  positive_reply_count int,
  negative_reply_count int,
  bounced_count int,
  unsubscribed_count int,
  meetings_booked_count int,
  opportunities_count int,
  completed_count int,
  raw jsonb not null default '{}'::jsonb,
  metrics_synced_at timestamptz
);

create table public.campaign_metric_snapshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  captured_at timestamptz not null default now(),
  metrics jsonb not null
);
create index on public.campaign_metric_snapshots(campaign_id, captured_at desc);

-- ---------------------------------------------------------------------
-- Email events, replies, classification, pipeline
-- ---------------------------------------------------------------------
create table public.email_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  event_type text not null,
  email citext,
  occurred_at timestamptz,
  source text not null default 'webhook' check (source in ('webhook','api','manual')),
  dedupe_key text,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index email_events_dedupe_uq on public.email_events(workspace_id, dedupe_key);
create index on public.email_events(workspace_id, event_type, occurred_at desc);

create table public.replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  external_email_id text,
  thread_id text,
  from_email citext,
  to_email citext,
  subject text,
  body_text text,
  body_html text,
  received_at timestamptz,
  is_auto_reply boolean not null default false,
  provider_label text,                     -- Instantly i_status / interest label if any
  current_category text,
  current_confidence numeric(4,3),
  manually_classified boolean not null default false,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index replies_ext_uq on public.replies(workspace_id, external_email_id);
create index on public.replies(workspace_id, current_category);

create table public.reply_classifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  reply_id uuid not null references public.replies(id) on delete cascade,
  category text not null check (category in (
    'positive_reply','interested','meeting_request','sample_request','pricing_request',
    'follow_up_later','referral','not_interested','wrong_person','already_using_competitor',
    'out_of_office','unsubscribe','other')),
  confidence numeric(4,3),
  reason text,
  method text not null check (method in ('rules','llm','manual','provider')),
  created_by uuid references public.users(id),
  created_at timestamptz not null default now()
);
create index on public.reply_classifications(reply_id, created_at desc);

create table public.sales_opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  stage text not null default 'new' check (stage in (
    'new','contacted','replied','interested','meeting_booked','demo_completed',
    'proposal_sent','closed_won','closed_lost','churned')),
  value numeric,
  currency text,
  notes text,
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.sales_opportunities(workspace_id, stage);
create index on public.sales_opportunities(company_id);

-- ---------------------------------------------------------------------
-- ICP & lookalikes
-- ---------------------------------------------------------------------
create table public.icp_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  active_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.icp_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  icp_profile_id uuid not null references public.icp_profiles(id) on delete cascade,
  version int not null,
  status text not null default 'draft' check (status in ('draft','proposed','active','archived','rejected')),
  origin text not null default 'manual' check (origin in ('manual','ai_recommendation')),
  company_filters jsonb not null default '{}'::jsonb,
  person_filters jsonb not null default '{}'::jsonb,
  buying_signals jsonb not null default '{}'::jsonb,
  rationale text,
  evidence jsonb not null default '{}'::jsonb,
  approved_by uuid references public.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (icp_profile_id, version)
);
alter table public.icp_profiles
  add constraint icp_profiles_active_version_fk foreign key (active_version_id) references public.icp_versions(id) on delete set null;

create table public.lookalike_searches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  icp_profile_id uuid references public.icp_profiles(id) on delete set null,
  reference_company_ids uuid[] not null,
  provider text not null default 'internal',
  status text not null default 'pending' check (status in ('pending','running','sample_ready','validated','rejected','failed')),
  sample_size int not null default 50,
  results jsonb not null default '[]'::jsonb,     -- [{company_id, similarity, matched_ref, similar, differences, reason, verdict}]
  approval_rate numeric(4,3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Research pipeline
-- ---------------------------------------------------------------------
create table public.research_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('discovery','website_research','enrichment','verification','lookalike','personalization','scoring')),
  product_id uuid references public.products(id) on delete set null,
  params jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','awaiting_approval','running','completed','failed','cancelled','budget_stopped')),
  estimated_cost_usd numeric(10,4),
  actual_cost_usd numeric(10,4) not null default 0,
  credits_consumed jsonb not null default '{}'::jsonb,
  companies_researched int not null default 0,
  contacts_enriched int not null default 0,
  qualified_leads int not null default 0,
  error text,
  created_by uuid references public.users(id),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.website_snapshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  domain text not null,
  url text not null,
  final_url text,
  page_type text not null default 'home',
  http_status int,
  fetch_status text not null check (fetch_status in ('ok','unreachable','blocked','timeout','error')),
  crawler text,                        -- apify actor id / crawler type
  title text,
  meta jsonb not null default '{}'::jsonb,
  html_storage_path text,              -- Supabase Storage path of raw HTML (scripts preserved)
  html_excerpt text,                   -- first N KB for quick inspection
  text_content text,
  content_hash text,
  research_job_id uuid references public.research_jobs(id) on delete set null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz
);
create index on public.website_snapshots(workspace_id, domain, fetched_at desc);

create table public.company_signals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  snapshot_id uuid references public.website_snapshots(id) on delete set null,
  signal_type text not null,
  detected_value text,
  status text not null check (status in ('detected','not_observed','unknown','requires_review')),
  evidence_snippet text,
  evidence_url text,
  detection_method text not null,       -- script_fingerprint | regex | keyword | html_parser | llm | manual | provider
  confidence numeric(4,3) not null default 0,
  detected_at timestamptz not null default now(),
  is_current boolean not null default true,
  version int not null default 1
);
create index on public.company_signals(company_id, signal_type, is_current);

create table public.lead_scores (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  total int not null,
  segment text not null check (segment in ('A','B','C')),
  breakdown jsonb not null,             -- per-component points + reasons
  research_incomplete boolean not null default false,
  config_snapshot jsonb not null default '{}'::jsonb,
  is_current boolean not null default true,
  computed_at timestamptz not null default now()
);
create index on public.lead_scores(contact_id, product_id, is_current);

create table public.personalization_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  variable_name text not null,          -- exact case, e.g. "gozlem_1"
  value text,
  language text not null default 'tr',
  rule_id text,
  evidence_signal_ids uuid[] not null default '{}',
  confidence numeric(4,3),
  status text not null default 'generated' check (status in ('generated','needs_research','manual','approved','rejected')),
  manually_edited boolean not null default false,
  version int not null default 1,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.personalization_records(company_id, product_id, variable_name, is_current);
create index on public.personalization_records(contact_id, product_id, is_current);

create table public.review_queue (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  target_campaign_id uuid references public.campaigns(id) on delete set null,
  bucket text not null check (bucket in ('ready_for_approval','needs_research','low_confidence','invalid_email','duplicate','previously_contacted','excluded','approved','rejected')),
  reasons jsonb not null default '[]'::jsonb,
  qc_checks jsonb not null default '{}'::jsonb,
  decided_by uuid references public.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index review_queue_contact_product_uq on public.review_queue(workspace_id, contact_id, product_id);
create index on public.review_queue(workspace_id, bucket);

-- ---------------------------------------------------------------------
-- Imports
-- ---------------------------------------------------------------------
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  file_name text not null,
  file_type text not null check (file_type in ('csv','xlsx','manual_domains')),
  storage_path text,
  lead_source_id uuid references public.lead_sources(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  headers text[] not null default '{}',
  column_mapping jsonb not null default '{}'::jsonb,
  status text not null default 'uploaded' check (status in ('uploaded','mapping','processing','completed','failed')),
  stats jsonb not null default '{}'::jsonb,
  error text,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  import_job_id uuid not null references public.import_jobs(id) on delete cascade,
  row_number int not null,
  raw jsonb not null,                    -- every original column kept
  normalized jsonb,
  outcome text check (outcome in ('created','merged','duplicate_in_file','excluded','previously_contacted','invalid','skipped')),
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  issues text[] not null default '{}',
  unique (import_job_id, row_number)
);

-- ---------------------------------------------------------------------
-- Exclusion / suppression
-- ---------------------------------------------------------------------
create table public.exclusion_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  reason text not null check (reason in ('customer','open_opportunity','unsubscribe','do_not_contact','competitor','hard_bounce','blacklist','cooldown','closed_lost','churned','other')),
  is_mandatory boolean not null default false,     -- mandatory lists cannot be overridden
  product_id uuid references public.products(id) on delete cascade, -- null = all products
  created_at timestamptz not null default now()
);

create table public.suppression_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  exclusion_list_id uuid references public.exclusion_lists(id) on delete cascade,
  level text not null check (level in ('email','domain','company')),
  value citext not null,               -- email, normalized domain or company id
  reason text not null,
  is_mandatory boolean not null default false,
  product_id uuid references public.products(id) on delete cascade,
  expires_at timestamptz,
  source text,
  created_at timestamptz not null default now()
);
create unique index suppression_uq on public.suppression_records(workspace_id, level, value, reason, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index on public.suppression_records(workspace_id, value);

-- ---------------------------------------------------------------------
-- Automation, scheduling, job queue
-- ---------------------------------------------------------------------
create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  icp_profile_id uuid references public.icp_profiles(id) on delete set null,
  name text not null,
  kind text not null check (kind in ('scheduled_discovery','replenish_pool')),
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  -- e.g. {"daily_company_target":50,"contacts_per_company":2,"min_score":75,
  --       "max_daily_cost_usd":5,"weekdays_only":true,"push_mode":"manual",
  --       "pool_min":200,"replenish_companies":300}
  last_run_at timestamptz,
  last_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  job_type text not null,               -- instantly.sync_status | instantly.sync_metrics | instantly.reconcile | automation.run ...
  interval_minutes int not null,
  payload jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, job_type, payload)
);

-- Durable job queue consumed by worker(s)
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','dead','cancelled')),
  priority int not null default 100,
  attempts int not null default 0,
  max_attempts int not null default 5,
  run_after timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  dedupe_key text,
  result jsonb,
  last_error text,
  research_job_id uuid references public.research_jobs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_claim_idx on public.jobs(status, run_after, priority);
create unique index jobs_dedupe_uq on public.jobs(workspace_id, dedupe_key) where dedupe_key is not null and status in ('queued','running');

create table public.job_logs (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete cascade,
  level text not null default 'info' check (level in ('debug','info','warn','error')),
  message text not null,
  data jsonb,
  created_at timestamptz not null default now()
);
create index on public.job_logs(job_id, id);
create index on public.job_logs(workspace_id, created_at desc);

-- Claim jobs atomically (SKIP LOCKED). Stale locks (> 15 min) are reclaimed.
create or replace function public.claim_jobs(p_worker text, p_limit int, p_types text[] default null)
returns setof public.jobs language plpgsql as $$
begin
  return query
  with c as (
    select j.id from public.jobs j
    where ((j.status = 'queued' and j.run_after <= now())
        or (j.status = 'running' and j.locked_at < now() - interval '15 minutes'))
      and (p_types is null or j.type = any(p_types))
    order by j.priority, j.run_after
    limit p_limit
    for update skip locked
  )
  update public.jobs j
     set status = 'running', locked_by = p_worker, locked_at = now(),
         attempts = j.attempts + 1, updated_at = now()
    from c where j.id = c.id
  returning j.*;
end $$;

create table public.sync_checkpoints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  scope text not null,                -- e.g. "campaigns", "leads:<campaign_external_id>", "emails"
  cursor text,                        -- starting_after value
  items_processed int not null default 0,
  status text not null default 'in_progress' check (status in ('in_progress','completed','error')),
  last_error text,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (workspace_id, provider, scope)
);

-- ---------------------------------------------------------------------
-- Costs & audit
-- ---------------------------------------------------------------------
create table public.api_usage (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,             -- apify | apollo | prospeo | email_verifier | llm | instantly
  operation text not null,
  research_job_id uuid references public.research_jobs(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  units numeric,                      -- requests, pages, tokens...
  credits numeric,
  cost_usd numeric(12,6) not null default 0,
  cost_is_estimate boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.api_usage(workspace_id, provider, created_at desc);

create table public.budgets (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null default 'all',
  daily_limit_usd numeric(10,2),
  monthly_limit_usd numeric(10,2),
  primary key (workspace_id, provider)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  level text not null default 'info',
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_user_id uuid references public.users(id),
  actor_kind text not null default 'user' check (actor_kind in ('user','worker','webhook','system')),
  action text not null,
  entity_type text,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_logs(workspace_id, created_at desc);

-- Instantly push batches (idempotent export of approved leads)
create table public.campaign_pushes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  mode text not null check (mode in ('existing_campaign','new_campaign','csv_export','audience')),
  contact_ids uuid[] not null,
  variable_mapping jsonb not null default '{}'::jsonb,
  status text not null default 'pending_approval' check (status in ('pending_approval','approved','running','completed','failed','cancelled')),
  approved_by uuid references public.users(id),
  approved_at timestamptz,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Saved campaign-ready audiences
create table public.audiences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  contact_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['workspaces','users','products','integration_connections','companies','contacts',
    'campaigns','campaign_leads','sales_opportunities','icp_profiles','lookalike_searches','research_jobs',
    'review_queue','import_jobs','automation_rules','jobs','sync_checkpoints','campaign_pushes']
  loop
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.workspaces enable row level security;
create policy ws_select on public.workspaces for select using (public.is_workspace_member(id));
create policy ws_update on public.workspaces for update using (public.is_workspace_member(id));

alter table public.users enable row level security;
create policy users_self on public.users for all using (id = auth.uid()) with check (id = auth.uid());

alter table public.workspace_members enable row level security;
create policy wm_select on public.workspace_members for select using (user_id = auth.uid() or public.is_workspace_member(workspace_id));

do $$
declare t text;
begin
  foreach t in array array['products','integration_connections','companies','contacts','contact_emails',
    'lead_sources','source_records','campaigns','campaign_sequences','campaign_leads','campaign_metrics',
    'campaign_metric_snapshots','email_events','replies','reply_classifications','sales_opportunities',
    'icp_profiles','icp_versions','lookalike_searches','research_jobs','website_snapshots','company_signals',
    'lead_scores','personalization_records','review_queue','import_jobs','import_rows','exclusion_lists',
    'suppression_records','automation_rules','scheduled_jobs','jobs','job_logs','sync_checkpoints',
    'api_usage','budgets','notifications','audit_logs','campaign_pushes','audiences']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I_member_all on public.%I for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))', t, t);
  end loop;
end $$;

-- Audit logs are append-only for users
drop policy audit_logs_member_all on public.audit_logs;
create policy audit_logs_select on public.audit_logs for select using (public.is_workspace_member(workspace_id));
create policy audit_logs_insert on public.audit_logs for insert with check (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------
-- Storage buckets (private)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('imports','imports', false) on conflict do nothing;
insert into storage.buckets (id, name, public) values ('snapshots','snapshots', false) on conflict do nothing;

create policy "members read own workspace files" on storage.objects for select
  using (bucket_id in ('imports','snapshots') and public.is_workspace_member(((storage.foldername(name))[1])::uuid));
create policy "members upload own workspace files" on storage.objects for insert
  with check (bucket_id in ('imports','snapshots') and public.is_workspace_member(((storage.foldername(name))[1])::uuid));
