-- Nearby ride Web Push v2 (FILE ONLY — not applied by the app deploy).
-- Apply on the production project only after RS approves going live.
-- Purely additive: the v1 function public.nearby_partner_push_targets stays as it is,
-- and the app falls back to it while this function is missing.
--
-- Who is included: approved partners (go_applications.role = 'rider', status = 'approved')
-- with a push subscription, whose position is inside 8 km (straight line) of the pickup, and who are
--   * Online in Rider Mode (go_rider_state.is_online), using their latest heartbeat position, OR
--   * have any saved position (user_last_locations or the Rider Mode heartbeat) newer than
--     p_window_hours hours (default 6; the server passes NEARBY_LOCATION_WINDOW_HOURS).
-- The requester is excluded. Returns distance_km so the push can say "{x} কিমি দূরে".
-- Read-only (stable, security invoker). Only the service role may execute it.

create or replace function public.nearby_partner_push_targets_v2(
  p_lat double precision,
  p_lng double precision,
  p_exclude uuid,
  p_window_hours integer default 6
)
returns table (
  user_id uuid,
  endpoint text,
  p256dh text,
  auth text,
  distance_km double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with win as (
    select pg_catalog.now() - pg_catalog.make_interval(hours => least(greatest(coalesce(p_window_hours, 6), 1), 24)) as since
  ),
  spots as (
    -- Newest known position per partner from either source.
    select distinct on (x.user_id) x.user_id, x.lat, x.lng, x.updated_at
    from (
      select l.user_id, l.lat, l.lng, l.updated_at
      from public.user_last_locations l
      union all
      select r.user_id, r.lat, r.lng, r.updated_at
      from public.go_rider_state r
      where r.lat is not null and r.lng is not null
    ) x
    order by x.user_id, x.updated_at desc
  ),
  candidates as (
    select sp.user_id,
           public.push_haversine_km(sp.lat, sp.lng, p_lat, p_lng) as distance_km
    from spots sp
    join public.go_applications a
      on a.user_id = sp.user_id
     and a.role = 'rider'
     and a.status = 'approved'
    left join public.go_rider_state st
      on st.user_id = sp.user_id
    cross join win
    where sp.user_id <> p_exclude
      and (coalesce(st.is_online, false) or sp.updated_at > win.since)
      and sp.lat between p_lat - (8.0 / 111.32) - 0.02 and p_lat + (8.0 / 111.32) + 0.02
      and sp.lng between p_lng - (8.0 / (111.32 * greatest(cos(radians(p_lat)), 0.2))) - 0.02
                     and p_lng + (8.0 / (111.32 * greatest(cos(radians(p_lat)), 0.2))) + 0.02
  )
  select s.user_id, s.endpoint, s.p256dh, s.auth, c.distance_km
  from candidates c
  join public.push_subscriptions s
    on s.user_id = c.user_id
  where c.distance_km <= 8
  order by c.distance_km asc
  limit 80;
$$;

revoke all on function public.nearby_partner_push_targets_v2(double precision, double precision, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.nearby_partner_push_targets_v2(double precision, double precision, uuid, integer)
  to service_role;
