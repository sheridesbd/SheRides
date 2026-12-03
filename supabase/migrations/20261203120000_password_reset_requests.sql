-- "Password ভুলে গেছি" requests from the single mobile-number door. Only the server (service role)
-- reads and writes them; admin answers each with a one-time login link.
create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  phone text not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users (id) on delete set null
);
create index if not exists password_reset_requests_open on public.password_reset_requests (created_at desc) where handled_at is null;
alter table public.password_reset_requests enable row level security;
revoke all on public.password_reset_requests from anon, authenticated;
