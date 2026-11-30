-- SheRides: bKash payments straight to the rider's own personal bKash.
--
--   * A rider saves her personal bKash number (only she and admins can read it).
--   * A bKash ride can only be accepted by a rider who has saved a number.
--   * After a bKash ride is accepted, the passenger sees the rider's number, sends the fare
--     in her bKash app and enters the bKash TrxID; the rider confirms she received it.
--   * No money passes through SheRides and no payment API is used.
--   * Safe to run more than once.

alter table public.go_rider_state add column if not exists bkash_number text;
alter table public.go_rider_state drop constraint if exists go_rider_state_bkash_number_check;
alter table public.go_rider_state add constraint go_rider_state_bkash_number_check
  check (bkash_number is null or bkash_number ~ '^01[3-9][0-9]{8}$');

alter table public.go_rides add column if not exists payment_status text not null default 'unpaid';
alter table public.go_rides add column if not exists bkash_trx_id text;
alter table public.go_rides add column if not exists bkash_paid_at timestamptz;
alter table public.go_rides drop constraint if exists go_rides_payment_status_check;
alter table public.go_rides add constraint go_rides_payment_status_check
  check (payment_status in ('unpaid', 'claimed', 'confirmed'));

-- Rider saves (or clears) her personal bKash number.
create or replace function public.go_set_bkash_number(p_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  v text := regexp_replace(coalesce(p_number, ''), '[^0-9]', '', 'g');
begin
  if me is null or not public.go_is_approved('rider') then raise exception 'Only approved SheRides riders can add a bKash number'; end if;
  if v like '880%' then v := '0' || substr(v, 4); end if;
  if v = '' then
    update public.go_rider_state set bkash_number = null where user_id = me;
    return;
  end if;
  if v !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid 11-digit bKash number, like 01XXXXXXXXX'; end if;
  insert into public.go_rider_state (user_id, bkash_number) values (me, v)
  on conflict (user_id) do update set bkash_number = excluded.bkash_number;
end;
$$;
revoke all on function public.go_set_bkash_number(text) from public, anon;
grant execute on function public.go_set_bkash_number(text) to authenticated;

-- A bKash ride cannot be taken by a rider who has no bKash number saved.
create or replace function public.go_require_rider_bkash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method = 'bkash' and new.rider_id is not null and old.rider_id is distinct from new.rider_id then
    if not exists (select 1 from public.go_rider_state s where s.user_id = new.rider_id and s.bkash_number is not null) then
      raise exception 'Add your bKash number on the rider page before taking a bKash ride';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists go_require_rider_bkash on public.go_rides;
create trigger go_require_rider_bkash before update on public.go_rides
  for each row execute function public.go_require_rider_bkash();

-- The two people on a bKash ride see where to send the money and the payment state.
create or replace function public.go_ride_bkash(p_ride_id uuid)
returns table (bkash_number text, payment_status text, bkash_trx_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.bkash_number, r.payment_status, r.bkash_trx_id
  from public.go_rides r
  left join public.go_rider_state s on s.user_id = r.rider_id
  where r.id = p_ride_id
    and r.payment_method = 'bkash'
    and r.rider_id is not null
    and r.status in ('accepted', 'in_progress', 'completed')
    and ((select auth.uid()) in (r.passenger_id, r.rider_id) or public.is_admin());
$$;
revoke all on function public.go_ride_bkash(uuid) from public, anon;
grant execute on function public.go_ride_bkash(uuid) to authenticated;

-- Passenger: "I sent the money", with the bKash TrxID.
create or replace function public.go_pay_bkash(p_ride_id uuid, p_trx text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r public.go_rides;
  v text := upper(btrim(coalesce(p_trx, '')));
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into r from public.go_rides where id = p_ride_id for update;
  if not found or r.passenger_id <> me then raise exception 'Ride not found'; end if;
  if r.payment_method <> 'bkash' then raise exception 'This ride is paid in cash'; end if;
  if r.rider_id is null or r.status not in ('accepted', 'in_progress', 'completed') then
    raise exception 'You can pay after a rider accepts your ride';
  end if;
  if r.payment_status = 'confirmed' then raise exception 'This payment is already confirmed'; end if;
  if v !~ '^[A-Z0-9]{6,20}$' then raise exception 'Enter the bKash TrxID (6-20 letters and numbers)'; end if;
  update public.go_rides set payment_status = 'claimed', bkash_trx_id = v, bkash_paid_at = now() where id = p_ride_id;
  perform public.notify_member(r.rider_id, me, 'go_message', 'Passenger sent your bKash fare. Check and confirm it.', '/go/ride/' || p_ride_id);
end;
$$;
revoke all on function public.go_pay_bkash(uuid, text) from public, anon;
grant execute on function public.go_pay_bkash(uuid, text) to authenticated;

-- Rider: "the money reached my bKash".
create or replace function public.go_confirm_bkash(p_ride_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r public.go_rides;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into r from public.go_rides where id = p_ride_id for update;
  if not found or r.rider_id is distinct from me then raise exception 'Ride not found'; end if;
  if r.payment_method <> 'bkash' then raise exception 'This ride is paid in cash'; end if;
  if r.payment_status <> 'claimed' then raise exception 'The passenger has not sent a TrxID yet'; end if;
  update public.go_rides set payment_status = 'confirmed' where id = p_ride_id;
  perform public.notify_member(r.passenger_id, me, 'go_message', 'Your rider confirmed your bKash payment. Thank you!', '/go/ride/' || p_ride_id);
end;
$$;
revoke all on function public.go_confirm_bkash(uuid) from public, anon;
grant execute on function public.go_confirm_bkash(uuid) to authenticated;
