-- Run ONCE per Supabase project, after 20261130090000_ride_notifications.sql.
-- Test project first. Replace the two placeholders in the SQL editor; never commit real values.
--   <APP_URL>  the deployment that should send the pushes, e.g. https://example.vercel.app
--   <SECRET>   the same value as that deployment's PUSH_DISPATCH_SECRET
-- A protected Vercel Preview also needs ?x-vercel-protection-bypass=<token> on the URL.

create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into private.push_dispatch (url, secret)
values ('<APP_URL>/api/push/dispatch', '<SECRET>')
on conflict (singleton) do update set url = excluded.url, secret = excluded.secret;

-- Every minute: raise the 30-minute admin alerts, then ask the app to send anything waiting.
select cron.schedule('go-ride-alerts', '* * * * *',
  $job$ select public.go_alert_unassigned_rides(); select private.go_ping_dispatch(); $job$);

-- To stop: select cron.unschedule('go-ride-alerts');
