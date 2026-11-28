-- SheRides scheduled-ride pilot: booking rules.
--
--   1. Pre-bookings need at least 2 hours' notice (compared as absolute time, so the
--      result is the same for Bangladesh time whatever timezone a phone is set to).
--   2. A captain cannot accept a pre-booking after its pickup time. Staff still can assign.
--   3. Every cancellation and captain release is recorded with who did it, and the other
--      side is notified (also when staff cancel).
--   4. The captain's position is not shared before 1 hour ahead of a pre-booked pickup,
--      and is cleared when the ride ends or she releases it.
--   5. Public trip links also stop 2 hours after a cancellation.
--
-- Additive and safe to run more than once. No existing rows are changed.

-- 1. Notice period -------------------------------------------------------------------------
create or replace function public.go_pilot_booking_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'scheduled' and (new.scheduled_at is null or new.scheduled_at < now() + interval '2 hours') then
    raise exception 'Pre-bookings need at least 2 hours'' notice (Bangladesh time)';
  end if;
  return new;
end;
$$;
revoke all on function public.go_pilot_booking_notice() from public, anon, authenticated;
drop trigger if exists go_pilot_booking_notice on public.go_rides;
create trigger go_pilot_booking_notice before insert on public.go_rides
  for each row execute function public.go_pilot_booking_notice();

-- 2 + 4. Late acceptance and location sharing -----------------------------------------------
create or replace function public.go_pilot_ride_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'scheduled' and old.rider_id is null and new.rider_id is not null
     and new.scheduled_at <= now() and not public.is_staff() then
    raise exception 'The pickup time for this booking has passed';
  end if;

  if (new.status in ('completed', 'cancelled') and new.status is distinct from old.status)
     or (new.rider_id is null and old.rider_id is not null)
     or (new.kind = 'scheduled' and new.status = 'accepted' and new.scheduled_at > now() + interval '1 hour') then
    new.rider_lat := null;
    new.rider_lng := null;
    new.rider_seen_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.go_pilot_ride_guard() from public, anon, authenticated;
drop trigger if exists go_pilot_ride_guard on public.go_rides;
create trigger go_pilot_ride_guard before update on public.go_rides
  for each row execute function public.go_pilot_ride_guard();

-- 3. Cancellation record ---------------------------------------------------------------------
create table if not exists public.go_ride_events (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.go_rides(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text not null check (actor_role in ('passenger', 'rider', 'staff')),
  event text not null check (event in ('cancelled', 'rider_released')),
  reason text check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists go_ride_events_ride_idx on public.go_ride_events (ride_id, created_at);
create index if not exists go_ride_events_actor_idx on public.go_ride_events (actor_id, created_at desc);

alter table public.go_ride_events enable row level security;
revoke all on public.go_ride_events from public, anon, authenticated;
grant select on public.go_ride_events to authenticated;
grant select on public.go_ride_events to service_role;

drop policy if exists "Ride events for participants and staff" on public.go_ride_events;
create policy "Ride events for participants and staff" on public.go_ride_events
  for select to authenticated
  using (
    actor_id = (select auth.uid())
    or public.is_staff()
    or exists (
      select 1 from public.go_rides r
      where r.id = ride_id and (select auth.uid()) in (r.passenger_id, r.rider_id)
    )
  );

create or replace function public.go_cancel_ride(p_ride_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r public.go_rides;
  why text := nullif(btrim(left(coalesce(p_reason, ''), 200)), '');
  who text;
  staff record;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into r from public.go_rides where id = p_ride_id for update;
  if not found or (r.passenger_id <> me and r.rider_id is distinct from me and not public.is_staff()) then
    raise exception 'Ride not found';
  end if;
  if r.status not in ('requested', 'accepted') then raise exception 'A started or finished ride cannot be cancelled'; end if;

  who := case when me = r.passenger_id then 'passenger' when me = r.rider_id then 'rider' else 'staff' end;

  if who = 'rider' then
    -- The captain backs out: the booking goes back on the board.
    update public.go_rides set rider_id = null, status = 'requested', accepted_at = null where id = p_ride_id;
    insert into public.go_ride_events (ride_id, actor_id, actor_role, event, reason)
    values (p_ride_id, me, who, 'rider_released', why);
    perform public.notify_member(r.passenger_id, me, 'go_rider_cancelled', 'Your rider cancelled. We are finding another rider.', '/go/ride/' || p_ride_id);
    for staff in select id from public.profiles where role in ('admin', 'moderator') loop
      perform public.notify_member(staff.id, me, 'go_rider_cancelled', 'A captain released a booking. It needs a new captain.', '/admin/go#unassigned');
    end loop;
    return;
  end if;

  update public.go_rides
  set status = 'cancelled', cancelled_by = me, cancelled_at = now(), cancel_reason = why
  where id = p_ride_id;
  insert into public.go_ride_events (ride_id, actor_id, actor_role, event, reason)
  values (p_ride_id, me, who, 'cancelled', why);

  -- notify_member skips the person who did it.
  perform public.notify_member(r.passenger_id, me, 'go_cancelled', 'A SheRides ride was cancelled', '/go/ride/' || p_ride_id);
  if r.rider_id is not null then
    perform public.notify_member(r.rider_id, me, 'go_cancelled', 'A SheRides ride was cancelled', '/go/ride/' || p_ride_id);
  end if;
end;
$$;
revoke all on function public.go_cancel_ride(uuid, text) from public, anon;
grant execute on function public.go_cancel_ride(uuid, text) to authenticated;

-- 5. Public trip link --------------------------------------------------------------------------
create or replace function public.go_shared_trip(p_token uuid)
returns table (
  status text, pickup_text text, drop_text text, rider_first_name text, bike_plate text,
  rider_lat double precision, rider_lng double precision, rider_seen_at timestamptz,
  started_at timestamptz, completed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.status, r.pickup_text, r.drop_text, split_part(p.full_name, ' ', 1), a.bike_plate,
         r.rider_lat, r.rider_lng, r.rider_seen_at, r.started_at, r.completed_at
  from public.go_ride_secrets s
  join public.go_rides r on r.id = s.ride_id
  left join public.profiles p on p.id = r.rider_id
  left join public.go_applications a on a.user_id = r.rider_id and a.role = 'rider'
  where s.share_token = p_token
    and (r.completed_at is null or r.completed_at > now() - interval '2 hours')
    and (r.cancelled_at is null or r.cancelled_at > now() - interval '2 hours');
$$;
revoke all on function public.go_shared_trip(uuid) from public;
grant execute on function public.go_shared_trip(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
