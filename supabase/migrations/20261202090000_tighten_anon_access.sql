-- Tighten leftover anonymous access flagged by the Supabase Security Advisor.
-- Every function below already refuses anonymous callers inside its body
-- (auth.uid() / is_admin() / service-role checks); this removes the grant too.
begin;

do $$
declare
  fn text;
  fns text[] := array[
    'public.admin_dashboard_counts()',
    'public.admin_list_user_details()',
    'public.get_emergency_alert_for_recipient(uuid)',
    'public.submit_emergency_alert(text,text,double precision,double precision)',
    'public.update_my_rider_location(double precision,double precision)'
  ];
begin
  foreach fn in array fns loop
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon', fn);
    end if;
  end loop;
end $$;

-- Trigger functions run from triggers only; nobody needs to call them through the API.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('go_hire_guard','go_hire_notify_staff','go_notify_ride_changed',
                        'go_notify_ride_requested','go_ping_push_after_event',
                        'go_require_rider_bkash','rls_auto_enable')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- Pin the search_path of the profile role guard.
do $$
begin
  if to_regprocedure('public.protect_profile_role()') is not null then
    alter function public.protect_profile_role() set search_path = public;
  end if;
end $$;

-- Public buckets serve files by URL without a SELECT policy; a broad policy only lets
-- clients list every file name. Remove broad read policies on avatars/posts.
do $$
declare
  r record;
begin
  for r in
    select policyname
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT'
      and (coalesce(qual, '') ~ $q$bucket_id\s*=\s*'(avatars|posts)'$q$ or coalesce(qual, '') ~ $q$bucket_id = 'avatars'|bucket_id = 'posts'$q$)
      and coalesce(qual, '') !~ 'auth\.uid|owner|foldername'
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

commit;
