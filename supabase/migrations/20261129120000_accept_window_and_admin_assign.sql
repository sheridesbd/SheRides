-- SheRides pre-bookings: riders accept within 30 minutes, then the admin assigns.
--
--   * An approved rider can accept a pre-booking only in the first 30 minutes after it was requested.
--   * After that it waits for the admin ("Assign Rider"). Nothing is rewritten and no timer job is
--     needed: the age of the request decides.
--   * Staff cannot assign a rider who already has a ride within 60 minutes of the pickup time.
--
-- Needs 20261129090000_scheduled_pilot_booking_rules.sql first. Safe to run more than once.

create or replace function public.go_pilot_accept_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'scheduled' or old.rider_id is not null or new.rider_id is null then
    return new;
  end if;

  if new.rider_id = (select auth.uid()) and not public.is_staff() then
    if old.created_at <= now() - interval '30 minutes' then
      raise exception 'The 30-minute acceptance time has ended. SheRides will assign a rider.';
    end if;
  elsif exists (
    select 1 from public.go_rides r
    where r.rider_id = new.rider_id
      and r.id <> new.id
      and (
        r.status = 'in_progress'
        or (r.status = 'accepted'
            and coalesce(r.scheduled_at, r.accepted_at) > new.scheduled_at - interval '60 minutes'
            and coalesce(r.scheduled_at, r.accepted_at) < new.scheduled_at + interval '60 minutes')
      )
  ) then
    raise exception 'This rider already has a ride near that pickup time';
  end if;

  return new;
end;
$$;
revoke all on function public.go_pilot_accept_window() from public, anon, authenticated;
drop trigger if exists go_pilot_accept_window on public.go_rides;
create trigger go_pilot_accept_window before update on public.go_rides
  for each row execute function public.go_pilot_accept_window();

notify pgrst, 'reload schema';
