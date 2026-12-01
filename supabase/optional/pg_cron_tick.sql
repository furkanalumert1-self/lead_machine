-- OPTIONAL: run the job scheduler every minute from Supabase itself (no external worker needed
-- for light workloads, works on the Vercel Hobby plan). Requires pg_cron + pg_net extensions
-- (Supabase Dashboard → Database → Extensions). Replace the two placeholders before running.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'callypso-tick',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://YOUR-APP.vercel.app/api/cron/tick',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 60000
  );
  $$
);
-- To remove: select cron.unschedule('callypso-tick');
