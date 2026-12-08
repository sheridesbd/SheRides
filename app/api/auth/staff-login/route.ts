import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EMAIL_PATTERN } from "@/lib/admin/staff";
import { clientIp, tooManyAttempts } from "@/lib/server/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const REJECTED = "Incorrect email or password.";

/**
 * Hidden fallback for staff who cannot use the emailed link (/admin-login?password=1).
 * Staff (admin / moderator) sign-in with email and password.
 * The password is checked with a throw-away client; a session cookie is created ONLY when the
 * account's role in the database is admin or moderator. Passengers and riders never get a session here.
 */
export async function POST(request: Request) {
  let email = "";
  let password = "";
  try {
    const body = (await request.json()) as { email?: unknown; password?: unknown };
    email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!EMAIL_PATTERN.test(email) || password.length < 1 || password.length > 200) {
    return NextResponse.json({ error: REJECTED }, { status: 400 });
  }

  if (tooManyAttempts(`ip:${clientIp(request)}`, 20, 15 * 60_000) || tooManyAttempts(`em:${email}`, 8, 15 * 60_000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait 15 minutes and try again." }, { status: 429 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = createAdminClient();
  if (!url || !anon || !admin) return NextResponse.json({ error: "Sign-in is not available right now." }, { status: 503 });

  try {
    const probe = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await probe.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) return NextResponse.json({ error: REJECTED }, { status: 401 });

    const { data: profile } = await admin.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    const role = profile?.role;
    if (role !== "admin" && role !== "moderator") {
      // Same message as a wrong password: do not reveal that the account exists.
      await probe.auth.signOut();
      return NextResponse.json({ error: REJECTED }, { status: 401 });
    }

    const session = await createServerSupabase();
    if (!session) return NextResponse.json({ error: "Sign-in is not available right now." }, { status: 503 });
    const { error: sessionError } = await session.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (sessionError) return NextResponse.json({ error: "Could not start your session. Try again." }, { status: 500 });

    return NextResponse.json({ ok: true, role, next: role === "admin" ? "/admin" : "/admin/go" });
  } catch {
    return NextResponse.json({ error: "Could not sign in. Try again." }, { status: 500 });
  }
}
