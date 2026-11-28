// A throwaway in-memory Postgres (PGlite) with the few Supabase pieces the migrations expect.
// Never connects to a real project.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, phone text,
  raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now(),
  updated_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz,
  encrypted_password text, instance_id uuid, aud text, role text, confirmed_at timestamptz, phone_confirmed_at timestamptz);
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid, identity_data jsonb,
  provider text, provider_id text, created_at timestamptz default now(), updated_at timestamptz default now(), last_sign_in_at timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
create table auth.refresh_tokens (id bigserial primary key, user_id text, session_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user::text) $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', auth.uid(), 'role', auth.role()) $$;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz default now());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create publication supabase_realtime;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

/** Retired SOS/social migrations that cannot replay on an empty database. Ride tables do not depend on them. */
export const KNOWN_UNREPLAYABLE = [
  "20260830174500_security_approval_audit_followup.sql",
  "20260903020000_make_sos_resilient_without_location.sql",
  "20260903024500_admin_emergency_alert_center.sql",
];

export async function buildDatabase() {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(STUB);
  const root = fileURLToPath(new URL("../../supabase/", import.meta.url));
  const migrations = readdirSync(`${root}migrations`).sort();
  const failed = [];
  for (const file of ["schema.sql", ...migrations.map((name) => `migrations/${name}`)]) {
    try {
      await db.exec(readFileSync(root + file, "utf8"));
    } catch (error) {
      failed.push({ file: file.replace("migrations/", ""), message: error.message });
      await db.exec("rollback").catch(() => {});
    }
  }
  return { db, failed };
}

/** Run one statement as a signed-in member (or anon when userId is null), with row-level security applied. */
export async function as(db, userId, sql, params = []) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)", [
    userId ?? "",
    userId ? "authenticated" : "anon",
  ]);
  await db.exec(`set role ${userId ? "authenticated" : "anon"}`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false)");
  }
}
