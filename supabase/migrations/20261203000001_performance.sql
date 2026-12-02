-- =====================================================================
-- Performance: RLS evaluated once per query, measured indexes, single-call dashboard RPCs,
-- workspace bootstrap RPC. Additive / non-destructive; security semantics unchanged.
-- Measured on 50k contacts (see PERFORMANCE_AUDIT.md).
-- =====================================================================

-- Workspaces of the current user. Used as `workspace_id in (select public.user_workspace_ids())`,
-- which Postgres evaluates ONCE per statement (hashed subplan) instead of calling
-- is_workspace_member(workspace_id) for every row.
create or replace function public.user_workspace_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.workspace_id from public.workspace_members m where m.user_id = auth.uid();
$$;
grant execute on function public.user_workspace_ids() to authenticated, anon;

-- Re-create the member policies with the set-based form (same rule: user must be a member of the row's workspace).
do $$
declare t text;
begin
  foreach t in array array['products','integration_connections','companies','contacts','contact_emails',
    'lead_sources','source_records','campaigns','campaign_sequences','campaign_leads','campaign_metrics',
    'campaign_metric_snapshots','email_events','replies','reply_classifications','sales_opportunities',
    'icp_profiles','icp_versions','lookalike_searches','research_jobs','website_snapshots','company_signals',
    'lead_scores','personalization_records','review_queue','import_jobs','import_rows','exclusion_lists',
    'suppression_records','automation_rules','scheduled_jobs','jobs','job_logs','sync_checkpoints',
    'api_usage','budgets','notifications','campaign_pushes','audiences',
    'sync_runs','integration_capabilities','apollo_searches','apollo_search_versions','search_filter_presets',
    'audience_recommendations','search_campaign_links']
  loop
    execute format('drop policy if exists %I_member_all on public.%I', t, t);
    execute format('create policy %I_member_all on public.%I for all using (workspace_id in (select public.user_workspace_ids())) with check (workspace_id in (select public.user_workspace_ids()))', t, t);
  end loop;
end $$;
drop policy if exists audit_logs_select on public.audit_logs;
drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_select on public.audit_logs for select using (workspace_id in (select public.user_workspace_ids()));
create policy audit_logs_insert on public.audit_logs for insert with check (workspace_id in (select public.user_workspace_ids()));

-- ---------------------------------------------------------------------
-- Indexes chosen from EXPLAIN ANALYZE of the app's list/detail queries
-- ---------------------------------------------------------------------
create index if not exists contacts_ws_created_idx on public.contacts(workspace_id, created_at desc);
create index if not exists companies_ws_updated_idx on public.companies(workspace_id, updated_at desc);
create index if not exists replies_ws_received_idx on public.replies(workspace_id, received_at desc);
create index if not exists replies_contact_idx on public.replies(contact_id);
create index if not exists replies_campaign_received_idx on public.replies(campaign_id, received_at desc);
create index if not exists campaign_leads_contact_idx on public.campaign_leads(contact_id);
create index if not exists campaign_leads_campaign_created_idx on public.campaign_leads(campaign_id, created_at);
create index if not exists review_queue_ws_bucket_updated_idx on public.review_queue(workspace_id, bucket, updated_at desc);
create index if not exists review_queue_contact_idx on public.review_queue(contact_id);
create index if not exists sales_opportunities_contact_idx on public.sales_opportunities(contact_id);
create index if not exists contact_emails_contact_idx on public.contact_emails(contact_id);
create index if not exists notifications_ws_unread_idx on public.notifications(workspace_id, created_at desc) where read_at is null;
create index if not exists jobs_ws_status_idx on public.jobs(workspace_id, status);
create index if not exists campaigns_ws_created_remote_idx on public.campaigns(workspace_id, created_remote_at desc);
create index if not exists api_usage_ws_created_idx on public.api_usage(workspace_id, created_at);

-- ---------------------------------------------------------------------
-- Workspace bootstrap: one call per session instead of 3–5 queries per page
-- ---------------------------------------------------------------------
create or replace function public.ensure_workspace_defaults() returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  select m.workspace_id into ws from public.workspace_members m where m.user_id = auth.uid() order by m.created_at limit 1;
  if ws is null then return null; end if;
  if not exists (select 1 from public.products where workspace_id = ws) then
    insert into public.products(workspace_id, slug, name, research_profile, description, personalization_variables) values
      (ws, 'callypso-engage', 'Callypso Engage', 'ecommerce', 'E-ticaret otomasyonları', array['marka','altyapi','gozlem_1','gozlem_2']),
      (ws, 'omniexport', 'OmniExport', 'export', 'İhracat müşteri kazanımı ve teklif takip otomasyonları', array['marka','gozlem_1','gozlem_2']),
      (ws, 'geoadra', 'GeoAdra', 'geo', 'Yapay zekâ aramalarında marka görünürlüğü', array['marka']);
    insert into public.exclusion_lists(workspace_id, name, reason, is_mandatory) values
      (ws, 'Unsubscribes (mandatory)', 'unsubscribe', true), (ws, 'Hard bounces (mandatory)', 'hard_bounce', true),
      (ws, 'Do not contact (mandatory)', 'do_not_contact', true), (ws, 'Customers', 'customer', false),
      (ws, 'Competitors', 'competitor', false), (ws, 'Manual blacklist', 'blacklist', false);
  end if;
  insert into public.automation_rules(workspace_id, product_id, name, kind, enabled, config)
    select ws, p.id, 'Lead havuzu kontrolü', 'replenish_pool', true, '{"pool_min":200}'::jsonb
    from public.products p
    where p.workspace_id = ws and not exists (select 1 from public.automation_rules r where r.workspace_id = ws and r.kind = 'replenish_pool' and r.product_id = p.id);
  return ws;
end $$;
grant execute on function public.ensure_workspace_defaults() to authenticated;

-- ---------------------------------------------------------------------
-- Dashboard: every number in one round trip (RLS applies: security invoker)
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary(p_product uuid default null) returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  camps as (select id, status, remote_state from public.campaigns where p_product is null or product_id = p_product),
  met as (select m.* from public.campaign_metrics m join camps c on c.id = m.campaign_id),
  rq as (select bucket from public.review_queue where p_product is null or product_id = p_product)
  select jsonb_build_object(
    'generated_at', now(),
    'campaigns_total', (select count(*) from camps),
    'campaigns_active', (select count(*) from camps where status in ('active','running_subsequences')),
    'campaigns_archived', (select count(*) from camps where status in ('completed','paused','draft') or remote_state = 'deleted_remotely'),
    'contacts_total', (select count(*) from public.contacts where p_product is null or assigned_product_id = p_product),
    'companies_total', (select count(*) from public.companies),
    'replies_7d', (select count(*) from public.replies r where r.received_at >= now() - interval '7 days' and not r.is_auto_reply and (p_product is null or r.campaign_id in (select id from camps))),
    'positive_total', (select count(*) from public.replies r where r.current_category in ('positive_reply','interested','meeting_request','sample_request','pricing_request','referral') and (p_product is null or r.campaign_id in (select id from camps))),
    'meetings_total', (select count(*) from public.sales_opportunities o where o.stage in ('meeting_booked','demo_completed','proposal_sent','closed_won') and (p_product is null or o.product_id = p_product or o.campaign_id in (select id from camps))),
    'won_total', (select count(*) from public.sales_opportunities o where o.stage = 'closed_won' and (p_product is null or o.product_id = p_product or o.campaign_id in (select id from camps))),
    'review_pending', (select count(*) from rq where bucket in ('ready_for_approval','low_confidence','needs_research')),
    'review_ready', (select count(*) from rq where bucket = 'ready_for_approval'),
    'campaign_ready', (select count(*) from rq where bucket = 'approved'),
    'research_pending', (select count(*) from public.companies where research_status in ('pending','queued','in_progress')),
    'research_done', (select count(*) from public.companies where research_status = 'completed'),
    'research_failed', (select count(*) from public.companies where research_status = 'failed'),
    'personalized', (select count(distinct company_id) from public.personalization_records where is_current and (p_product is null or product_id = p_product)),
    'imported_contacts', (select count(*) from public.contacts where source_import_job_id is not null and (p_product is null or assigned_product_id = p_product)),
    'transferred', (select count(*) from public.campaign_leads cl where cl.added_by_app and (p_product is null or cl.campaign_id in (select id from camps))),
    'recs_new', (select count(*) from public.audience_recommendations where status = 'suggested' and (p_product is null or product_id = p_product)),
    'searches_saved', (select count(*) from public.apollo_searches where status = 'active' and (p_product is null or product_id = p_product)),
    'searches_awaiting_export', (select count(*) from public.apollo_searches where status = 'active' and workflow_status = 'awaiting_leadmash_export' and (p_product is null or product_id = p_product)),
    'jobs_pending', (select count(*) from public.jobs where status in ('queued','running')),
    'jobs_failed', (select count(*) from public.jobs where status in ('failed','dead')),
    'contacted_sum', (select sum(contacted_count) from met),
    'replies_sum', (select sum(reply_count) from met),
    'bounced_sum', (select sum(bounced_count) from met),
    'sent_sum', (select sum(emails_sent_count) from met),
    'metrics_synced_at', (select max(metrics_synced_at) from met),
    'cost_total', (select coalesce(sum(cost_usd), 0) from public.api_usage),
    'cost_apify', (select coalesce(sum(cost_usd), 0) from public.api_usage where provider = 'apify'),
    'qualified_total', (select count(*) from rq where bucket in ('ready_for_approval','approved'))
  );
$$;
grant execute on function public.dashboard_summary(uuid) to authenticated;

-- Daily series for the performance chart (real data only):
-- sent = day-over-day increase of the latest per-campaign emails_sent_count snapshot; replies/positives from replies; meetings from pipeline stage changes.
create or replace function public.dashboard_series(p_days int default 30, p_product uuid default null) returns table(day date, sent bigint, replies bigint, positives bigint, meetings bigint)
language sql stable security invoker set search_path = public as $$
  with days as (select generate_series((current_date - (p_days - 1))::date, current_date, interval '1 day')::date as day),
  camps as (select id from public.campaigns where p_product is null or product_id = p_product),
  snap as (
    select date_trunc('day', s.captured_at)::date as day, s.campaign_id,
           max((s.metrics->>'emails_sent_count')::bigint) as sent
    from public.campaign_metric_snapshots s
    where s.campaign_id in (select id from camps) and s.captured_at >= current_date - (p_days)
    group by 1, 2),
  sent as (
    select day, greatest(sent - coalesce(lag(sent) over (partition by campaign_id order by day), sent), 0) as v
    from snap),
  sent_day as (select day, sum(v)::bigint as v from sent group by day),
  rep as (
    select r.received_at::date as day, count(*) filter (where not r.is_auto_reply) as replies,
           count(*) filter (where r.current_category in ('positive_reply','interested','meeting_request','sample_request','pricing_request','referral')) as positives
    from public.replies r where r.received_at >= current_date - (p_days - 1) and (p_product is null or r.campaign_id in (select id from camps)) group by 1),
  meet as (
    select o.stage_changed_at::date as day, count(*) as v from public.sales_opportunities o
    where o.stage in ('meeting_booked','demo_completed') and o.stage_changed_at >= current_date - (p_days - 1) group by 1)
  select d.day, coalesce(s.v, 0), coalesce(r.replies, 0), coalesce(r.positives, 0), coalesce(m.v, 0)
  from days d left join sent_day s on s.day = d.day left join rep r on r.day = d.day left join meet m on m.day = d.day
  order by d.day;
$$;
grant execute on function public.dashboard_series(int, uuid) to authenticated;
