import { NextResponse } from "next/server";
import { normalizeBdPhone } from "@/lib/phone";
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
 * Uber-style single door. One mobile number = one account.
 * action=check  → { exists }: an existing member is asked for her password, a new number gets the application form.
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

  const { data: owner, error } = await admin.from("member_phones").select("user_id").eq("phone", phone).maybeSingle();
  if (error) return NextResponse.json({ error: "এখন দেখা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।" }, { status: 503 });
  const userId = (owner?.user_id as string | undefined) ?? null;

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
