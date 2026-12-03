-- Passenger "Approve" in /admin/go did nothing: the server approves with the service-role key
-- (no signed-in user, so auth.uid() is null and is_admin() is false), and this old trigger
-- silently put `verified` back to false. Only guard real signed-in members; the server
-- (service role, used after requirePermission("review")) may approve.
-- Already applied to sherides-production on 3 Dec 2026.
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_admin() then
    new.role := old.role;
    new.verified := old.verified;
  end if;
  return new;
end;
$$;
