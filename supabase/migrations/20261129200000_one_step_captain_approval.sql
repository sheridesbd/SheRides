-- SheRides: one approval for captains.
-- * A new member can send her captain application (selfie, NID, licence, bike) right after sign-up,
--   without waiting for a separate membership approval first.
-- * When an admin approves that captain application, her membership is approved at the same time.
-- Passengers still only need the membership approval. Safe to run more than once.

create or replace function public.go_submit_application(
  p_role text,
  p_full_name text,
  p_nid_number text,
  p_emergency_name text,
  p_emergency_phone text,
  p_nid_front_path text,
  p_nid_back_path text,
  p_selfie_path text,
  p_license_number text,
  p_license_path text,
  p_bike_model text,
  p_bike_plate text,
  p_bike_papers_path text,
  p_declared_female boolean,
  p_bike_brand text,
  p_bike_chassis text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  existing public.go_applications;
  app_id uuid;
  prefix text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_role not in ('passenger', 'rider') then raise exception 'Invalid role'; end if;
  -- Captains apply straight after sign-up: approving the application also approves the membership.
  if p_role <> 'rider' and not exists (select 1 from public.profiles where id = me and (verified = true or role = 'admin')) then
    raise exception 'Your SheRides membership must be approved first';
  end if;
  if coalesce(p_declared_female, false) is not true then
    raise exception 'SheRides rides are for women only';
  end if;

  -- Every document must be inside the applicant's own private folder.
  prefix := me::text || '/go/';
  if left(p_nid_front_path, length(prefix)) <> prefix
     or left(p_selfie_path, length(prefix)) <> prefix
     or (p_nid_back_path is not null and left(p_nid_back_path, length(prefix)) <> prefix)
     or (p_license_path is not null and left(p_license_path, length(prefix)) <> prefix)
     or (p_bike_papers_path is not null and left(p_bike_papers_path, length(prefix)) <> prefix) then
    raise exception 'Invalid document upload';
  end if;
  if p_role = 'rider' then
    if nullif(btrim(p_bike_brand), '') is null then raise exception 'Add the bike brand'; end if;
    if upper(regexp_replace(coalesce(p_bike_chassis, ''), '[^A-Za-z0-9-]', '', 'g')) !~ '^[A-Z0-9-]{6,25}$' then
      raise exception 'Add a valid chassis number';
    end if;
  end if;

  select * into existing from public.go_applications where user_id = me and role = p_role;
  if found and existing.status in ('pending', 'approved') then
    raise exception 'You already have a % application (%).', p_role, existing.status;
  end if;
  if found and existing.status = 'suspended' then
    raise exception 'This account is suspended from SheRides rides. Contact an admin.';
  end if;

  insert into public.go_applications as a (
    user_id, role, status, full_name, nid_number, emergency_contact_name, emergency_contact_phone,
    nid_front_path, nid_back_path, selfie_path, license_number, license_path,
    bike_brand, bike_model, bike_plate, bike_chassis, bike_papers_path, declared_female, admin_notes, reviewed_by, reviewed_at
  ) values (
    me, p_role, 'pending', btrim(p_full_name), p_nid_number, nullif(btrim(p_emergency_name), ''),
    nullif(btrim(p_emergency_phone), ''), p_nid_front_path, p_nid_back_path, p_selfie_path,
    nullif(btrim(p_license_number), ''), p_license_path, nullif(btrim(p_bike_brand), ''), nullif(btrim(p_bike_model), ''),
    nullif(upper(btrim(p_bike_plate)), ''),
    nullif(upper(regexp_replace(coalesce(p_bike_chassis, ''), '[^A-Za-z0-9-]', '', 'g')), ''), p_bike_papers_path, true, null, null, null
  )
  on conflict (user_id, role) do update set
    status = 'pending', full_name = excluded.full_name, nid_number = excluded.nid_number,
    emergency_contact_name = excluded.emergency_contact_name,
    emergency_contact_phone = excluded.emergency_contact_phone,
    nid_front_path = excluded.nid_front_path, nid_back_path = excluded.nid_back_path,
    selfie_path = excluded.selfie_path, license_number = excluded.license_number,
    license_path = excluded.license_path, bike_brand = excluded.bike_brand, bike_model = excluded.bike_model,
    bike_chassis = excluded.bike_chassis,
    bike_plate = excluded.bike_plate, bike_papers_path = excluded.bike_papers_path,
    declared_female = true, admin_notes = null, reviewed_by = null, reviewed_at = null,
    updated_at = now()
  returning a.id into app_id;

  return app_id;
end;
$$;
revoke all on function public.go_submit_application(text, text, text, text, text, text, text, text, text, text, text, text, text, boolean, text, text) from public, anon;
grant execute on function public.go_submit_application(text, text, text, text, text, text, text, text, text, text, text, text, text, boolean, text, text) to authenticated;

create or replace function public.go_admin_review(p_application_id uuid, p_status text, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  app public.go_applications;
  note text := nullif(btrim(left(coalesce(p_notes, ''), 500)), '');
  body text;
begin
  if (select auth.uid()) is null or not public.is_staff() then
    raise exception 'Administrator access required';
  end if;
  if p_status not in ('approved', 'rejected', 'suspended', 'pending') then
    raise exception 'Invalid status';
  end if;
  if p_status in ('rejected', 'suspended') and char_length(coalesce(note, '')) < 2 then
    raise exception 'Write a short reason before rejecting';
  end if;

  select * into app from public.go_applications where id = p_application_id for update;
  if not found then raise exception 'Application not found'; end if;

  update public.go_applications
  set status = p_status,
      admin_notes = note,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      updated_at = now()
  where id = p_application_id;

  -- One approval: an approved captain is also an approved SheRides member.
  if p_status = 'approved' then
    update public.profiles set verified = true where id = app.user_id and verified is not true;
  end if;

  if p_status in ('rejected', 'suspended') and app.role = 'rider' then
    update public.go_rider_state set is_online = false where user_id = app.user_id;
  end if;

  body := case
    when app.role = 'passenger' and p_status = 'approved' then 'approved your booking access. You can book rides now.'
    when app.role = 'passenger' and p_status = 'rejected' then 'did not approve booking yet. ' || note
    when app.role = 'rider' and p_status = 'approved' then 'approved your captain application. You can go online.'
    when app.role = 'rider' and p_status = 'rejected' then 'did not approve your captain application. ' || note
    when p_status = 'suspended' then 'suspended your SheRides access. ' || note
    else 'moved your SheRides application back to review.'
  end;

  perform public.notify_member(
    app.user_id, (select auth.uid()), 'go_review', body, '/go'
  );
end;
$$;

revoke all on function public.go_admin_review(uuid, text, text) from public, anon;
grant execute on function public.go_admin_review(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
