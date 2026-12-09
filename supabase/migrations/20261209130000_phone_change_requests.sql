-- A member asks to change her mobile number from her profile. Nothing changes until staff approve.
-- Only the server (service role) reads and writes these rows. No existing rows are changed.
create table if not exists public.phone_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  old_phone text,
  new_phone text not null check (new_phone ~ '^8801[0-9]{9}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reason text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

-- One open request per member.
create unique index if not exists phone_change_requests_one_open
  on public.phone_change_requests (user_id) where status = 'pending';
create index if not exists phone_change_requests_pending
  on public.phone_change_requests (created_at desc) where status = 'pending';

alter table public.phone_change_requests enable row level security;
revoke all on public.phone_change_requests from anon, authenticated;
grant all on public.phone_change_requests to service_role;
