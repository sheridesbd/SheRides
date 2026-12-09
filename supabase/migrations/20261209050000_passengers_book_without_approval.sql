-- A signed-in passenger can book without admin approval.
-- A partner can accept rides only after her rider application is approved.
-- This does not update or delete any rows.
--
-- Optional, not run by the app. Use it only if you also want existing passenger profiles marked verified:
-- update public.profiles p
-- set verified = true
-- where coalesce(p.verified, false) = false
--   and coalesce(p.role, '') not in ('admin', 'moderator')
--   and not exists (
--     select 1 from public.go_applications a
--     where a.user_id = p.id
--       and a.role = 'rider'
--       and a.status in ('pending', 'rejected', 'suspended')
--   );

create or replace function public.go_is_approved(target_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when target_role = 'passenger' then (select auth.uid()) is not null
    else exists (
      select 1 from public.go_applications a
      where a.user_id = (select auth.uid())
        and a.role = target_role
        and a.status = 'approved'
    )
  end;
$$;

revoke all on function public.go_is_approved(text) from public, anon;
grant execute on function public.go_is_approved(text) to authenticated;

notify pgrst, 'reload schema';
