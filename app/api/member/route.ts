import { NextResponse } from "next/server";
import { normalizeBdPhone } from "@/lib/phone";
import { findMemberId, openMemberByPhone } from "@/lib/server/member-session";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const hits = new Map<string, number[]>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

/**
 * One mobile number = one account.
 * action=enter  → existing number is signed in on this phone; a new number returns exists:false.
 * action=check  → { exists } only, for callers that just need to know.
 * action=forgot → files a password-reset request that admin answers with a one-time login link.
 */
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "সার্ভার ঠিকভাবে চালু নেই। একটু পরে আবার চেষ্টা করুন।" }, { status: 500 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (tooMany(`member:${ip}`, 40)) return NextResponse.json({ error: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { action?: string; phone?: string } | null;
  const phone = normalizeBdPhone(String(body?.phone ?? ""));
  if (!phone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });

  const found = await findMemberId(admin, phone);
  if (found.error) return NextResponse.json({ error: found.error }, { status: 503 });
  const userId = found.userId;

  if (body?.action === "enter") {
    if (!userId) return NextResponse.json({ exists: false });
    const opened = await openMemberByPhone(admin, userId);
    if (opened.staff) return NextResponse.json({ error: opened.error, exists: true, staff: true }, { status: 403 });
    if (opened.error) return NextResponse.json({ error: opened.error, exists: true, signedIn: false }, { status: 500 });
    return NextResponse.json({ exists: true, signedIn: true });
  }

  if (body?.action === "forgot") {
    if (tooMany(`forgot:${phone}`, 3)) return NextResponse.json({ ok: true });
    if (userId) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: open } = await admin
        .from("password_reset_requests")
        .select("id")
        .eq("user_id", userId)
        .is("handled_at", null)
        .gte("created_at", since)
        .limit(1);
      if (!open?.length) await admin.from("password_reset_requests").insert({ user_id: userId, phone });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ exists: Boolean(userId) });
}
