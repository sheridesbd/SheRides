import { NextResponse } from "next/server";
import { normalizeBdPhone } from "@/lib/phone";
import { findMemberId } from "@/lib/server/member-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const hits = new Map<string, number[]>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

async function me() {
  const session = await createServerSupabase();
  const admin = createAdminClient();
  if (!session || !admin) return { error: NextResponse.json({ error: "Not configured on the server." }, { status: 500 }) };
  const { data } = await session.auth.getUser();
  const userId = data.user?.id;
  if (!userId) return { error: NextResponse.json({ error: "SheRides আবার খুলে চেষ্টা করুন।" }, { status: 401 }) };
  return { admin, userId };
}

/** Her current mobile number, any open change request, and the last decision. */
export async function GET() {
  const ctx = await me();
  if ("error" in ctx) return ctx.error;
  const { admin, userId } = ctx;
  const [{ data: phoneRow }, { data: requests }] = await Promise.all([
    admin.from("member_phones").select("phone").eq("user_id", userId).maybeSingle(),
    admin.from("phone_change_requests").select("new_phone, status, reason, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(1),
  ]);
  let phone = (phoneRow?.phone as string | undefined) ?? null;
  if (!phone) {
    const { data: profile } = await admin.from("profiles").select("mobile_number").eq("id", userId).maybeSingle();
    phone = normalizeBdPhone(String(profile?.mobile_number ?? "")) ?? null;
  }
  const last = requests?.[0] ?? null;
  return NextResponse.json({ phone, request: last });
}

/** Files a change request. The number only changes after staff approve it. */
export async function POST(request: Request) {
  const ctx = await me();
  if ("error" in ctx) return ctx.error;
  const { admin, userId } = ctx;
  if (tooMany(`phone-change:${userId}`, 5)) return NextResponse.json({ error: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { phone?: string } | null;
  const newPhone = normalizeBdPhone(String(body?.phone ?? ""));
  if (!newPhone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });

  const { data: profile } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profile?.role === "admin" || profile?.role === "moderator") {
    return NextResponse.json({ error: "স্টাফের নম্বর admin panel থেকে বদলানো হয়।" }, { status: 403 });
  }

  const { data: phoneRow } = await admin.from("member_phones").select("phone").eq("user_id", userId).maybeSingle();
  const oldPhone = (phoneRow?.phone as string | undefined) ?? null;
  if (oldPhone === newPhone) return NextResponse.json({ error: "এটাই আপনার এখনকার নম্বর।" }, { status: 400 });

  const owner = await findMemberId(admin, newPhone);
  if (owner.error) return NextResponse.json({ error: owner.error }, { status: 503 });
  if (owner.userId && owner.userId !== userId) {
    return NextResponse.json({ error: "এই নম্বর অন্য একটি SheRides account-এ আছে।" }, { status: 409 });
  }

  // One open request: a new ask replaces the number in the open one.
  const { data: open } = await admin.from("phone_change_requests").select("id").eq("user_id", userId).eq("status", "pending").maybeSingle();
  const { error } = open
    ? await admin.from("phone_change_requests").update({ new_phone: newPhone, old_phone: oldPhone, created_at: new Date().toISOString() }).eq("id", open.id)
    : await admin.from("phone_change_requests").insert({ user_id: userId, old_phone: oldPhone, new_phone: newPhone });
  if (error) return NextResponse.json({ error: "এখন পাঠানো যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
