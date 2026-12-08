-- Nearby ride Web Push.
-- Apply on the production project (seqhingecriewrzpofyj) when going live.
-- This file is not applied by the app deploy.
--
-- Who is notified: approved partners. In this app a partner is
-- go_applications.role = 'rider' and status = 'approved' (the people who
-- accept rides in Rider Mode). Passengers are not notified. The requester
-- is excluded even if she is also an approved partner.
--
-- Distance is straight-line haversine (not go_distance_km, which inflates
-- by 1.3 for road distance). No distance extension is required.
-- Locations older than 30 minutes are ignored.
--
-- Members can read and write only their own rows. The Next.js server reads
-- every row with the service role, which bypasses RLS, and sends Web Push.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_len check (char_length(endpoint) between 12 and 2048),
  constraint push_subscriptions_endpoint_https check (endpoint ~ '^https://'),
  constraint push_subscriptions_p256dh_len check (char_length(p256dh) between 1 and 255),
  constraint push_subscriptions_auth_len check (char_length(auth) between 1 and 255),
  constraint push_subscriptions_user_endpoint unique (user_id, endpoint),
  constraint push_subscriptions_endpoint_key unique (endpoint)
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

create table if not exists public.user_last_locations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  updated_at timestamptz not null default now(),
  constraint user_last_locations_lat check (lat >= -90 and lat <= 90),
  constraint user_last_locations_lng check (lng >= -180 and lng <= 180)
);

create index if not exists user_last_locations_updated_at_idx
  on public.user_last_locations (updated_at desc);

create index if not exists user_last_locations_lat_lng_idx
  on public.user_last_locations (lat, lng);

-- One row per ride so a retried request does not notify twice.
-- Only the service role can see this table.
create table if not exists public.ride_push_dispatches (
  ride_id uuid primary key references public.go_rides (id) on delete cascade,
  sent_at timestamptz not null default now(),
  recipient_count integer not null default 0 check (recipient_count >= 0)
);

alter table public.push_subscriptions enable row level security;
alter table public.user_last_locations enable row level security;
alter table public.ride_push_dispatches enable row level security;

revoke all on table public.push_subscriptions from public, anon, authenticated;
revoke all on table public.user_last_locations from public, anon, authenticated;
revoke all on table public.ride_push_dispatches from public, anon, authenticated;

grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant select, insert, update, delete on table public.push_subscriptions to service_role;
grant select, insert, update, delete on table public.user_last_locations to authenticated;
grant select, insert, update, delete on table public.user_last_locations to service_role;
grant select, insert, update, delete on table public.ride_push_dispatches to service_role;

drop policy if exists "Users read own push subscriptions" on public.push_subscriptions;
create policy "Users read own push subscriptions"
  on public.push_subscriptions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own push subscriptions" on public.push_subscriptions;
create policy "Users insert own push subscriptions"
  on public.push_subscriptions
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own push subscriptions" on public.push_subscriptions;
create policy "Users update own push subscriptions"
  on public.push_subscriptions
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own push subscriptions" on public.push_subscriptions;
create policy "Users delete own push subscriptions"
  on public.push_subscriptions
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users read own last location" on public.user_last_locations;
create policy "Users read own last location"
  on public.user_last_locations
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own last location" on public.user_last_locations;
create policy "Users insert own last location"
  on public.user_last_locations
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own last location" on public.user_last_locations;
create policy "Users update own last location"
  on public.user_last_locations
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own last location" on public.user_last_locations;
create policy "Users delete own last location"
  on public.user_last_locations
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- No policies on ride_push_dispatches: authenticated and anon cannot see it.
-- service_role bypasses RLS.

create or replace function public.touch_push_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.touch_push_updated_at() from public, anon, authenticated;

drop trigger if exists push_subscriptions_touch on public.push_subscriptions;
create trigger push_subscriptions_touch
  before insert or update on public.push_subscriptions
  for each row execute function public.touch_push_updated_at();

drop trigger if exists user_last_locations_touch on public.user_last_locations;
create trigger user_last_locations_touch
  before insert or update on public.user_last_locations
  for each row execute function public.touch_push_updated_at();

-- Straight-line kilometres. Immutable so it can be used in the filter below.
create or replace function public.push_haversine_km(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
returns double precision
language sql
immutable
parallel safe
strict
set search_path = ''
as $$
  select 2 * 6371.0 * asin(least(1.0, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
$$;

revoke all on function public.push_haversine_km(double precision, double precision, double precision, double precision)
  from public, anon, authenticated;
grant execute on function public.push_haversine_km(double precision, double precision, double precision, double precision)
  to service_role;

-- Approved partners inside an 8 km circle of the pickup, with a fix newer than 30 minutes.
create or replace function public.nearby_partner_push_targets(
  p_lat double precision,
  p_lng double precision,
  p_exclude uuid
)
returns table (
  user_id uuid,
  endpoint text,
  p256dh text,
  auth text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.user_id, s.endpoint, s.p256dh, s.auth
  from public.user_last_locations l
  join public.go_applications a
    on a.user_id = l.user_id
   and a.role = 'rider'
   and a.status = 'approved'
  join public.push_subscriptions s
    on s.user_id = l.user_id
  where l.user_id <> p_exclude
    and l.updated_at > pg_catalog.now() - interval '30 minutes'
    and l.lat between p_lat - (8.0 / 111.32) - 0.02 and p_lat + (8.0 / 111.32) + 0.02
    and l.lng between p_lng - (8.0 / (111.32 * greatest(cos(radians(p_lat)), 0.2))) - 0.02
                  and p_lng + (8.0 / (111.32 * greatest(cos(radians(p_lat)), 0.2))) + 0.02
    and public.push_haversine_km(l.lat, l.lng, p_lat, p_lng) <= 8
  limit 80;
$$;

revoke all on function public.nearby_partner_push_targets(double precision, double precision, uuid)
  from public, anon, authenticated;
grant execute on function public.nearby_partner_push_targets(double precision, double precision, uuid)
  to service_role;
