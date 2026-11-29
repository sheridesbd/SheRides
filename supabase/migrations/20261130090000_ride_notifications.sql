-- Ride notifications: one stored row per booking event and person, Web Push subscriptions,
-- exactly-once push claiming, and the 30-minute "assign a rider" alert.
-- Additive: no booking function is rewritten. Safe to run more than once.
-- Bodies are deliberately generic: they appear on lock screens, so no names, numbers or addresses.

alter table public.notifications add column if not exists event_key text;
create unique index if not exists notifications_user_event_key on public.notifications (user_id, event_key) where event_key is not null;
create index if not exists notifications_event_key on public.notifications (event_key) where event_key is not null;

create or replace function public.go_notify_event(p_user uuid, p_kind text, p_body text, p_href text, p_event_key text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, actor_id, kind, body, href, event_key)
  select p_user, null, p_kind, p_body, p_href, p_event_key
  where p_user is not null
  on conflict (user_id, event_key) where event_key is not null do nothing;
$$;
revoke all on function public.go_notify_event(uuid, text, text, text, text) from public, anon, authenticated;

-- The older request/accept functions still call notify_member for these two kinds with one shared
-- link per rider. The triggers below replace those rows, so the old ones are not written or revived.
create or replace function public.go_drop_legacy_ride_note()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.event_key is null and new.kind in ('go_request', 'go_accepted') then
    if tg_op = 'INSERT' then return null; end if;
    if new.created_at is distinct from old.created_at then return null; end if;
  end if;
  return new;
end $$;
drop trigger if exists go_drop_legacy_ride_note on public.notifications;
create trigger go_drop_legacy_ride_note before insert or update on public.notifications
  for each row execute function public.go_drop_legacy_ride_note();

-- 1. New request -> approved riders who can accept it (hire rides are assigned by staff only).
create or replace function public.go_notify_ride_requested()
returns trigger language plpgsql security definer set search_path = '' as $$
declare rider record;
begin
  if new.status <> 'requested' or new.rider_id is not null or new.kind not in ('now', 'scheduled') then
    return new;
  end if;
  for rider in
    select distinct a.user_id
    from public.go_applications a
    left join public.go_rider_state s on s.user_id = a.user_id
    where a.role = 'rider' and a.status = 'approved' and a.user_id <> new.passenger_id
      and (new.kind <> 'now'
        or (s.is_online and s.updated_at > now() - interval '10 minutes'
            and (s.lat is null or public.go_distance_km(s.lat, s.lng, new.pickup_lat, new.pickup_lng) <= 8)))
  loop
    perform public.go_notify_event(rider.user_id, 'go_request',
      case new.kind when 'now' then 'কাছেই একটি নতুন রাইড রিকোয়েস্ট এসেছে।'
        else 'নতুন রাইড রিকোয়েস্ট এসেছে। ৩০ মিনিটের মধ্যে গ্রহণ করুন।' end,
      '/?flow=partner&ride=' || new.id, 'request:' || new.id);
  end loop;
  return new;
end $$;
drop trigger if exists go_notify_ride_requested on public.go_rides;
create trigger go_notify_ride_requested after insert on public.go_rides
  for each row execute function public.go_notify_ride_requested();

-- 2. Accepted or assigned -> passenger; when someone else assigned her, the rider too.
create or replace function public.go_notify_ride_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'accepted' and new.rider_id is not null and old.rider_id is distinct from new.rider_id then
    perform public.go_notify_event(new.passenger_id, 'go_accepted', 'আপনার রাইড কনফার্ম হয়েছে।',
      '/?flow=ride&trip=' || new.id, 'confirmed:' || new.id || ':' || new.rider_id);
    if (select auth.uid()) is distinct from new.rider_id then
      perform public.go_notify_event(new.rider_id, 'go_accepted', 'SheRides আপনাকে একটি রাইড দিয়েছে।',
        '/?flow=partner&trip=' || new.id, 'assigned:' || new.id || ':' || new.rider_id);
    end if;
  end if;
  -- Nothing left to accept or assign: clear those alerts.
  if old.status = 'requested' and new.status <> 'requested' then
    update public.notifications set read = true
    where event_key in ('request:' || new.id, 'unassigned:' || new.id) and not read;
  end if;
  return new;
end $$;
drop trigger if exists go_notify_ride_changed on public.go_rides;
create trigger go_notify_ride_changed after update of status, rider_id on public.go_rides
  for each row execute function public.go_notify_ride_changed();

-- 3. Nobody accepted within 30 minutes -> admins. The row lock re-checks the booking at send time:
-- a ride being accepted right now is skipped, and an accepted one no longer matches.
create or replace function public.go_alert_unassigned_rides()
returns integer language plpgsql security definer set search_path = '' as $$
declare ride record; staff record; alerted integer := 0;
begin
  for ride in
    select r.id from public.go_rides r
    where r.kind = 'scheduled' and r.status = 'requested' and r.rider_id is null
      and r.created_at <= now() - interval '30 minutes' and r.scheduled_at > now()
      and not exists (select 1 from public.notifications n where n.event_key = 'unassigned:' || r.id)
    for update skip locked
  loop
    for staff in select id from public.profiles where role = 'admin' loop
      perform public.go_notify_event(staff.id, 'go_unassigned',
        '৩০ মিনিটে কোনো রাইডার রাইড নেননি। একজন রাইডার অ্যাসাইন করুন।',
        '/admin/go?ride=' || ride.id, 'unassigned:' || ride.id);
    end loop;
    alerted := alerted + 1;
  end loop;
  return alerted;
end $$;
revoke all on function public.go_alert_unassigned_rides() from public, anon, authenticated;
grant execute on function public.go_alert_unassigned_rides() to service_role;

create or replace function public.list_inbox_notifications(p_limit integer default 50)
returns table (id uuid, body text, href text, is_read boolean, created_at timestamptz, kind text,
  actor_id uuid, actor_name text, actor_avatar text)
language sql stable security definer set search_path = '' as $$
  select n.id, n.body, n.href, n.read, n.created_at, n.kind, n.actor_id,
    coalesce(nullif(btrim(p.full_name), ''), 'SheRides'), coalesce(p.avatar_url, '')
  from public.notifications n
  left join public.profiles p on p.id = n.actor_id
  where n.user_id = (select auth.uid())
    and n.kind in ('go_request', 'go_accepted', 'go_started', 'go_completed', 'go_rider_cancelled',
      'go_cancelled', 'go_low_rating', 'go_review', 'go_message', 'go_unassigned',
      'birthday', 'partner_review', 'membership_review')
    and coalesce(n.body, '') !~* 'urgent harassment|started following|commented on your|liked your|reacted to your message'
  order by n.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;
revoke all on function public.list_inbox_notifications(integer) from public, anon;
grant execute on function public.list_inbox_notifications(integer) to authenticated;

-- Web Push: one row per browser, so a phone and a laptop are enabled separately.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "Members see their own devices" on public.push_subscriptions;
create policy "Members see their own devices" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.push_subscriptions from anon, authenticated;
-- Stated explicitly: newer Supabase projects no longer grant table access by default.
grant select on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

create or replace function public.go_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first'; end if;
  -- The server posts to this address, so only the browsers' own push services are accepted.
  if p_endpoint is null or length(p_endpoint) > 1000 or p_endpoint !~
    '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)/' then
    raise exception 'This browser''s push service is not supported';
  end if;
  if coalesce(length(p_p256dh), 0) not between 20 and 200 or coalesce(length(p_auth), 0) not between 8 and 100 then
    raise exception 'Invalid push keys';
  end if;
  -- The same browser may now belong to another signed-in member.
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> me;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (me, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
  delete from public.push_subscriptions where user_id = me and id not in (
    select id from public.push_subscriptions where user_id = me order by created_at desc limit 10);
end $$;
revoke all on function public.go_save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.go_save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.go_remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;
revoke all on function public.go_remove_push_subscription(text) from public, anon;
grant execute on function public.go_remove_push_subscription(text) to authenticated;

create table if not exists public.push_deliveries (
  notification_id uuid not null references public.notifications on delete cascade,
  subscription_id uuid not null references public.push_subscriptions on delete cascade,
  claimed_at timestamptz not null default now(),
  attempts integer not null default 1,
  sent_at timestamptz,
  primary key (notification_id, subscription_id)
);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from anon, authenticated;

-- Hands each (notification, device) pair to one sender only. A failed send is retried at most twice.
create or replace function public.go_claim_push_jobs(p_limit integer default 100)
returns table (notification_id uuid, subscription_id uuid, kind text, body text, endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  with due as (
    select n.id as nid, s.id as sid
    from public.notifications n
    join public.push_subscriptions s on s.user_id = n.user_id and s.created_at <= n.created_at
    left join public.push_deliveries d on d.notification_id = n.id and d.subscription_id = s.id
    where n.event_key is not null and not n.read and n.created_at > now() - interval '1 hour'
      and (d.notification_id is null
        or (d.sent_at is null and d.attempts < 3 and d.claimed_at < now() - interval '2 minutes'))
      -- Checked at send time: do not ask anyone to accept or assign a ride that is no longer waiting.
      and (n.kind not in ('go_request', 'go_unassigned') or exists (
        select 1 from public.go_rides r
        where r.id = split_part(n.event_key, ':', 2)::uuid and r.status = 'requested' and r.rider_id is null))
    order by n.created_at
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
  ), claimed as (
    insert into public.push_deliveries as d (notification_id, subscription_id)
    select nid, sid from due
    on conflict (notification_id, subscription_id) do update set claimed_at = now(), attempts = d.attempts + 1
      where d.sent_at is null and d.attempts < 3 and d.claimed_at < now() - interval '2 minutes'
    returning d.notification_id, d.subscription_id
  )
  select c.notification_id, c.subscription_id, n.kind, n.body, s.endpoint, s.p256dh, s.auth
  from claimed c
  join public.notifications n on n.id = c.notification_id
  join public.push_subscriptions s on s.id = c.subscription_id;
$$;
revoke all on function public.go_claim_push_jobs(integer) from public, anon, authenticated;
grant execute on function public.go_claim_push_jobs(integer) to service_role;

create or replace function public.go_finish_push_job(p_notification uuid, p_subscription uuid, p_sent boolean, p_gone boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_gone then
    delete from public.push_subscriptions where id = p_subscription;
  elsif p_sent then
    update public.push_deliveries set sent_at = now()
    where notification_id = p_notification and subscription_id = p_subscription;
  end if;
end $$;
revoke all on function public.go_finish_push_job(uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.go_finish_push_job(uuid, uuid, boolean, boolean) to service_role;

-- Asks the app server to send waiting pushes. Does nothing until supabase/setup/push_schedule.sql has run.
create schema if not exists private;
create table if not exists private.push_dispatch (
  singleton boolean primary key default true check (singleton),
  url text not null,
  secret text not null
);

create or replace function private.go_ping_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare target private.push_dispatch;
begin
  select * into target from private.push_dispatch;
  if not found then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using target.url, jsonb_build_object('content-type', 'application/json', 'x-push-secret', target.secret), '{}'::jsonb;
exception when others then
  -- A booking must never fail because a push could not be requested; the schedule retries.
  raise warning 'push dispatch request failed: %', sqlerrm;
end $$;

create or replace function public.go_ping_push_after_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from added where event_key is not null) then
    perform private.go_ping_dispatch();
  end if;
  return null;
end $$;
drop trigger if exists go_ping_push_after_event on public.notifications;
create trigger go_ping_push_after_event after insert on public.notifications
  referencing new table as added for each statement execute function public.go_ping_push_after_event();

notify pgrst, 'reload schema';
