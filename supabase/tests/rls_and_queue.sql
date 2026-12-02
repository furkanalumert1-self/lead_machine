-- Integration checks for the schema: tenant isolation (RLS), job claiming, constraints.
-- Run after migrations on a scratch database (see scripts/verify-db.sh). Fails loudly on error.
\set ON_ERROR_STOP 1
begin;

-- two users → trigger creates a profile + personal workspace for each
insert into auth.users(id, email) values ('11111111-1111-1111-1111-111111111111', 'a@test.dev'), ('22222222-2222-2222-2222-222222222222', 'b@test.dev');

do $$
declare wa uuid; wb uuid; n int;
begin
  select workspace_id into wa from public.workspace_members where user_id = '11111111-1111-1111-1111-111111111111';
  select workspace_id into wb from public.workspace_members where user_id = '22222222-2222-2222-2222-222222222222';
  if wa is null or wb is null or wa = wb then raise exception 'workspace bootstrap failed'; end if;

  insert into public.companies(workspace_id, domain, legal_name) values (wa, 'a-firma.com', 'A Firma'), (wb, 'b-firma.com', 'B Firma');
  -- same domain allowed in different workspaces, not twice in the same one
  insert into public.companies(workspace_id, domain) values (wb, 'a-firma.com');
  begin
    insert into public.companies(workspace_id, domain) values (wa, 'a-firma.com');
    raise exception 'duplicate domain allowed';
  exception when unique_violation then null; end;
  -- NULL domains do not collide
  insert into public.companies(workspace_id, domain) values (wa, null), (wa, null);

  -- job queue: dedupe + claim
  insert into public.jobs(workspace_id, type, dedupe_key) values (wa, 'instantly.sync_campaigns', 'campaigns');
  begin
    insert into public.jobs(workspace_id, type, dedupe_key) values (wa, 'instantly.sync_campaigns', 'campaigns');
    raise exception 'job dedupe failed';
  exception when unique_violation then null; end;
  select count(*) into n from public.claim_jobs('w1', 10, null);
  if n <> 1 then raise exception 'claim_jobs returned %', n; end if;
  select count(*) into n from public.claim_jobs('w2', 10, null);
  if n <> 0 then raise exception 'job claimed twice'; end if;
  perform set_config('test.wb', wb::text, true);

  -- Apollo URL workflow tables
  insert into public.apollo_searches(workspace_id, name) values (wa, 'A search'), (wb, 'B search');
  insert into public.apollo_search_versions(workspace_id, search_id, version, search_type, filters, apollo_url, url_hash)
    select workspace_id, id, 1, 'people', '{}'::jsonb, 'https://app.apollo.io/#/people?page=1', 'h' from public.apollo_searches;
  begin
    insert into public.apollo_search_versions(workspace_id, search_id, version, search_type, filters, apollo_url, url_hash)
      select workspace_id, id, 1, 'people', '{}'::jsonb, 'x', 'h' from public.apollo_searches where name = 'A search';
    raise exception 'duplicate search version allowed';
  exception when unique_violation then null; end;
  insert into public.audience_recommendations(workspace_id, source, title, filters, apollo_url, fingerprint) values (wa, 'weekly', 'r', '{}', 'u', 'fp1');
  begin
    insert into public.audience_recommendations(workspace_id, source, title, filters, apollo_url, fingerprint) values (wa, 'weekly', 'r2', '{}', 'u', 'fp1');
    raise exception 'duplicate recommendation fingerprint allowed';
  exception when unique_violation then null; end;
end $$;

-- RLS: user A sees only own workspace rows
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
do $$
declare n int;
begin
  select count(*) into n from public.companies where domain = 'b-firma.com';
  if n <> 0 then raise exception 'RLS leak: user A can see workspace B'; end if;
  select count(*) into n from public.companies where domain = 'a-firma.com';
  if n <> 1 then raise exception 'RLS: user A should see exactly 1 own company, saw %', n; end if;
  if (public.dashboard_summary(null)->>'companies_total')::int <> (select count(*) from public.companies where workspace_id in (select workspace_id from public.workspace_members where user_id = '11111111-1111-1111-1111-111111111111')) then
    raise exception 'dashboard_summary counts rows outside the user workspace';
  end if;
  if (public.dashboard_summary(null)->>'searches_saved')::int <> 1 then raise exception 'dashboard_summary leaks apollo_searches'; end if;
  select count(*) into n from public.apollo_searches;
  if n <> 1 then raise exception 'RLS: apollo_searches leak (saw %)', n; end if;
  select count(*) into n from public.search_performance_metrics;
  if n <> 1 then raise exception 'RLS: search_performance_metrics view leak (saw %)', n; end if;
  begin
    insert into public.companies(workspace_id, domain) values (current_setting('test.wb')::uuid, 'x.com');
    raise exception 'RLS: insert into foreign workspace allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL DB CHECKS PASSED' as result;
rollback;
