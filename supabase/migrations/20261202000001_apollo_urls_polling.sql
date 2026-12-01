-- =====================================================================
-- Architecture update: Apollo URL Builder + LeadMash workflow + Instantly API polling.
-- Additive only: no existing table/column/row is dropped.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Instantly polling: richer checkpoints, sync run history, capabilities
-- ---------------------------------------------------------------------
alter table public.sync_checkpoints
  add column if not exists resource_type text,
  add column if not exists campaign_id uuid references public.campaigns(id) on delete set null,
  add column if not exists last_successful_sync timestamptz,
  add column if not exists last_attempted_sync timestamptz,
  add column if not exists last_processed_id text,
  add column if not exists last_updated_timestamp timestamptz,
  add column if not exists next_sync_at timestamptz,
  add column if not exists retry_count int not null default 0;

-- one row per sync execution (Sync History screen); logs stay in job_logs
create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null default 'instantly',
  resource_type text not null,          -- campaigns | campaign_leads | replies | bounces_unsubscribes | analytics | reconcile | capabilities
  trigger text not null default 'schedule' check (trigger in ('schedule','manual','initial','resume','full_resync')),
  job_id uuid references public.jobs(id) on delete set null,
  status text not null default 'running' check (status in ('running','succeeded','partial','failed')),
  records_processed int not null default 0,
  records_created int not null default 0,
  records_updated int not null default 0,
  request_count int not null default 0,
  rate_limited_count int not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists sync_runs_ws_idx on public.sync_runs(workspace_id, started_at desc);

-- which endpoints the configured API key can reach (no guessing)
create table if not exists public.integration_capabilities (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  capability text not null,             -- e.g. campaigns.list, leads.list, emails.list, analytics, webhooks
  endpoint text not null,
  status text not null check (status in ('available','forbidden','payment_required','unauthorized','not_found','error','not_used')),
  http_status int,
  detail text,
  checked_at timestamptz not null default now(),
  primary key (workspace_id, provider, capability)
);

-- ---------------------------------------------------------------------
-- Apollo URL Builder: searches, versions, presets, recommendations
-- ---------------------------------------------------------------------
create table if not exists public.apollo_searches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  product_id uuid references public.products(id) on delete set null,
  icp_version_id uuid references public.icp_versions(id) on delete set null,
  source_campaign_ids uuid[] not null default '{}',
  reference_company_ids uuid[] not null default '{}',
  origin text not null default 'manual' check (origin in ('manual','ai_guided','campaign_based','reference_companies','recommendation','preset')),
  current_version_id uuid,
  target_lead_count int,
  status text not null default 'active' check (status in ('active','archived')),
  workflow_status text not null default 'apollo_url_generated',
  last_used_at timestamptz,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists apollo_searches_ws_idx on public.apollo_searches(workspace_id, created_at desc);

create table if not exists public.apollo_search_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  search_id uuid not null references public.apollo_searches(id) on delete cascade,
  version int not null,
  search_type text not null check (search_type in ('people','companies')),
  filters jsonb not null,               -- validated ApolloFilters (zod)
  apollo_url text not null,
  url_hash text not null,               -- sha256 of URL (determinism / dedupe)
  explanation jsonb not null default '{}'::jsonb,  -- per-filter reasons from AI/rules
  change_summary text,                  -- what changed vs. parent (expand/narrow)
  parent_version_id uuid references public.apollo_search_versions(id) on delete set null,
  user_result_count int,                -- typed by the user from Apollo UI (never fetched)
  post_import_filters jsonb not null default '{}'::jsonb, -- e.g. technologies verified after Apify research
  created_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  unique (search_id, version)
);
alter table public.apollo_searches
  drop constraint if exists apollo_searches_current_version_fk;
alter table public.apollo_searches
  add constraint apollo_searches_current_version_fk foreign key (current_version_id) references public.apollo_search_versions(id) on delete set null;

-- Product presets (editable; seeded per workspace by the app)
create table if not exists public.search_filter_presets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  name text not null,
  sub_sector text,
  filters jsonb not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, product_id, name)
);

create table if not exists public.audience_recommendations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  source text not null check (source in ('campaign_analysis','reference_companies','weekly','pool_replenishment','ai_guided','preset')),
  title text not null,
  rationale text,
  evidence jsonb not null default '{}'::jsonb,
  filters jsonb not null,
  apollo_url text not null,
  fingerprint text not null,            -- prevents re-suggesting the same audience
  status text not null default 'suggested' check (status in ('suggested','accepted','dismissed')),
  apollo_search_id uuid references public.apollo_searches(id) on delete set null,
  source_campaign_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (workspace_id, fingerprint)
);

-- search ↔ Instantly campaign (which searches fed which campaigns)
create table if not exists public.search_campaign_links (
  search_id uuid not null references public.apollo_searches(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  relation text not null default 'fed' check (relation in ('source','fed')),
  created_at timestamptz not null default now(),
  primary key (search_id, campaign_id, relation)
);

-- ---------------------------------------------------------------------
-- LeadMash imports = existing import_jobs (no duplicate "lead_import_batches" table)
-- ---------------------------------------------------------------------
alter table public.import_jobs
  add column if not exists apollo_search_id uuid references public.apollo_searches(id) on delete set null,
  add column if not exists search_version_id uuid references public.apollo_search_versions(id) on delete set null,
  add column if not exists icp_version_id uuid references public.icp_versions(id) on delete set null,
  add column if not exists target_campaign_id uuid references public.campaigns(id) on delete set null,
  add column if not exists lead_source text not null default 'csv';
create index if not exists import_jobs_search_idx on public.import_jobs(apollo_search_id);

-- provenance on entities for the search funnel
alter table public.contacts
  add column if not exists source_import_job_id uuid references public.import_jobs(id) on delete set null,
  add column if not exists source_search_id uuid references public.apollo_searches(id) on delete set null;
create index if not exists contacts_source_search_idx on public.contacts(source_search_id);

-- AI classification stored separately from Instantly's own interest status
alter table public.replies
  add column if not exists ai_category text,
  add column if not exists ai_confidence numeric(4,3),
  add column if not exists provider_interest_status text;

-- manual sales stage must never be overwritten by automation
alter table public.sales_opportunities
  add column if not exists stage_source text not null default 'auto' check (stage_source in ('auto','manual'));

-- manual score override
alter table public.contacts
  add column if not exists score_manual boolean not null default false;

-- ---------------------------------------------------------------------
-- Search funnel view (computed, never stored as fake zeros)
-- ---------------------------------------------------------------------
create or replace view public.search_performance_metrics with (security_invoker = true) as
select
  s.id as search_id,
  s.workspace_id,
  (select v.user_result_count from public.apollo_search_versions v where v.id = s.current_version_id) as apollo_result_count,
  (select coalesce(sum((ij.stats->>'total_rows')::int), 0) from public.import_jobs ij where ij.apollo_search_id = s.id and ij.status = 'completed') as imported_rows,
  (select count(*) from public.contacts c where c.source_search_id = s.id) as unique_leads,
  (select count(*) from public.review_queue rq join public.contacts c on c.id = rq.contact_id where c.source_search_id = s.id and rq.bucket in ('ready_for_approval','approved')) as qualified_leads,
  (select count(*) from public.review_queue rq join public.contacts c on c.id = rq.contact_id where c.source_search_id = s.id and rq.bucket = 'approved') as campaign_ready_leads,
  (select count(distinct cl.contact_id) from public.campaign_leads cl join public.contacts c on c.id = cl.contact_id where c.source_search_id = s.id and cl.last_contacted_at is not null) as contacted_leads,
  (select count(distinct r.contact_id) from public.replies r join public.contacts c on c.id = r.contact_id where c.source_search_id = s.id and r.current_category in ('positive_reply','interested','meeting_request','sample_request','pricing_request','referral')) as positive_replies,
  (select count(*) from public.sales_opportunities o join public.contacts c on c.id = o.contact_id where c.source_search_id = s.id and o.stage in ('meeting_booked','demo_completed','proposal_sent','closed_won')) as meetings,
  (select count(*) from public.sales_opportunities o join public.contacts c on c.id = o.contact_id where c.source_search_id = s.id and o.stage = 'closed_won') as closed_won
from public.apollo_searches s;

-- ---------------------------------------------------------------------
-- updated_at triggers + RLS for new tables
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['apollo_searches','search_filter_presets'] loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['sync_runs','integration_capabilities','apollo_searches','apollo_search_versions','search_filter_presets','audience_recommendations','search_campaign_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_member_all on public.%I', t, t);
    execute format('create policy %I_member_all on public.%I for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))', t, t);
  end loop;
end $$;

-- automation kinds for the URL-based discovery workflow
alter table public.automation_rules drop constraint if exists automation_rules_kind_check;
alter table public.automation_rules add constraint automation_rules_kind_check
  check (kind in ('scheduled_discovery','replenish_pool','weekly_audience'));

-- optional Instantly-side verification when leads are added (re-verification before sending)
alter table public.campaign_pushes add column if not exists verify_on_import boolean not null default true;
