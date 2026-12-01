-- Per-moderator permissions set by the main admin. A moderator with no row keeps full
-- moderator access (backward compatible). Admins always have every permission.
begin;

create table if not exists public.staff_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  can_review boolean not null default true,
  can_rides boolean not null default true,
  can_places boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- Only the server (service role) reads or writes this table: no client policies.
alter table public.staff_permissions enable row level security;
revoke all on table public.staff_permissions from public, anon, authenticated;
grant all on table public.staff_permissions to service_role;

create or replace function public.staff_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_admin() then true
    when not public.is_staff() then false
    else coalesce((
      select case p_permission
        when 'review' then sp.can_review
        when 'rides' then sp.can_rides
        when 'places' then sp.can_places
        else false end
      from public.staff_permissions sp where sp.user_id = (select auth.uid())
    ), true)
  end;
$$;
revoke all on function public.staff_has_permission(text) from public, anon;
grant execute on function public.staff_has_permission(text) to authenticated, service_role;

-- Places are edited straight from the browser, so the database itself enforces the permission.
drop policy if exists "Staff manage places" on public.go_places;
create policy "Staff manage places" on public.go_places
  for all to authenticated
  using (public.staff_has_permission('places'))
  with check (public.staff_has_permission('places'));

notify pgrst, 'reload schema';

commit;
