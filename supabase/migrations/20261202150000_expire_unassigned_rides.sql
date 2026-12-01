-- Rides and hire requests that nobody picked up are cancelled automatically 3 hours later.
-- A scheduled ride or hire counts from the later of "requested at" and "booked for", so a
-- booking made for tomorrow is not cancelled today. Only rides with no rider are touched;
-- anything already accepted or started is never changed.

create or replace function public.go_expire_stale_rides()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id, passenger_id
    from public.go_rides
    where status = 'requested'
      and rider_id is null
      and greatest(created_at, coalesce(scheduled_at, created_at)) < now() - interval '3 hours'
    for update skip locked
  loop
    update public.go_rides
    set status = 'cancelled',
        cancelled_at = now(),
        cancel_reason = 'No rider was available within 3 hours'
    where id = r.id and status = 'requested' and rider_id is null;
    perform public.notify_member(
      r.passenger_id, null, 'go_cancelled',
      'Your ride request expired because no rider was available within 3 hours. You can request again anytime.',
      '/go'
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Only the server (service role) and the scheduler may run it; never anon or signed-in members.
revoke all on function public.go_expire_stale_rides() from public, anon, authenticated;
grant execute on function public.go_expire_stale_rides() to service_role;

-- Run every 10 minutes when pg_cron is available. The admin board also runs it on every load.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'go-expire-stale-rides';
  perform cron.schedule('go-expire-stale-rides', '*/10 * * * *', 'select public.go_expire_stale_rides()');
exception when others then
  raise notice 'pg_cron not enabled; stale rides are cleared when the admin board opens (%).', sqlerrm;
end $$;
