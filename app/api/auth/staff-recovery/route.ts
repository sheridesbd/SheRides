import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EMAIL_PATTERN, findAuthUserByEmail } from "@/lib/admin/staff";
import { clientIp, tooManyAttempts } from "@/lib/server/rate-limit";
import { SITE_URL } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const SENT = "If this email belongs to SheRides staff, a password reset link is on its way. Check the inbox and Spam.";

/**
 * Password recovery for staff. A reset email is sent only to emails that already hold an admin or
 * moderator role, and the reply is identical for every email so it never reveals who is staff.
 */
export async function POST(request: Request) {
  let email = "";
  try {
    const body = (await request.json()) as { email?: unknown };
    email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!EMAIL_PATTERN.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });

  if (tooManyAttempts(`rip:${clientIp(request)}`, 10, 60 * 60_000) || tooManyAttempts(`rem:${email}`, 3, 60 * 60_000)) {
    return NextResponse.json({ error: "Too many requests. Please try again in an hour." }, { status: 429 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = createAdminClient();
  if (!url || !anon || !admin) return NextResponse.json({ error: "Password reset is not available right now." }, { status: 503 });

  try {
    const user = await findAuthUserByEmail(admin, email);
    if (!user) return NextResponse.json({ ok: SENT });
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profile?.role !== "admin" && profile?.role !== "moderator") return NextResponse.json({ ok: SENT });

    // Implicit flow: the link carries the session itself, so it works in any browser or phone.
    const mailer = createClient(url, anon, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false } });
    const { error } = await mailer.auth.resetPasswordForEmail(email, { redirectTo: `${SITE_URL}/auth/callback?next=reset&staff=1` });
    if (error) {
      const text = /rate|limit|seconds/i.test(error.message)
        ? "Too many emails were sent just now. Wait a few minutes and try again."
        : "Could not send the reset email. Try again later.";
      return NextResponse.json({ error: text }, { status: 429 });
    }
    return NextResponse.json({ ok: SENT });
  } catch {
    return NextResponse.json({ error: "Could not send the reset email. Try again." }, { status: 500 });
  }
}
