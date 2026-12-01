import { NextResponse } from "next/server";
import { normalizeBdPhone } from "@/lib/phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * A signed-in member with no mobile number on her account (an old email account) adds one.
 * Only her own account is touched; a number that already belongs to someone else is refused.
 */
export async function POST(request: Request) {
  const session = await createServerSupabase();
  const { data } = session ? await session.auth.getUser() : { data: { user: null } };
  const userId = data.user?.id;
  if (!userId) return NextResponse.json({ error: "আগে login করুন।" }, { status: 401 });

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Server is not configured." }, { status: 500 });

  const body = (await request.json().catch(() => ({}))) as { phone?: unknown };
  const phone = normalizeBdPhone(typeof body.phone === "string" ? body.phone : "");
  if (!phone) return NextResponse.json({ error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" }, { status: 400 });

  const { data: own } = await admin.from("member_phones").select("phone").eq("user_id", userId).maybeSingle();
  if (own) return NextResponse.json({ ok: true });

  const { data: taken } = await admin.from("member_phones").select("user_id").eq("phone", phone).maybeSingle();
  if (taken) return NextResponse.json({ error: "এই নম্বর অন্য account-এ আছে।" }, { status: 409 });

  const { error } = await admin.from("member_phones").insert({ phone, user_id: userId });
  if (error) return NextResponse.json({ error: "নম্বর সেভ হয়নি। আবার চেষ্টা করুন।" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
