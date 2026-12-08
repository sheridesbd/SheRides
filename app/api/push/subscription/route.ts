import { NextResponse } from "next/server";
import { tooManyAttempts } from "@/lib/server/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ENDPOINT = /^https:\/\/[^\s]{8,2040}$/;
const KEY = /^[A-Za-z0-9_-]{8,255}$/;

function quiet() {
  return NextResponse.json({ ok: true });
}

/** Saves this browser's push subscription for the signed-in member. */
export async function POST(request: Request) {
  try {
    const session = await createServerSupabase();
    if (!session) return quiet();
    const { data } = await session.auth.getUser();
    const me = data.user?.id;
    if (!me) return NextResponse.json({ ok: false }, { status: 401 });
    if (tooManyAttempts(`push-sub:${me}`, 30, 60 * 60 * 1000)) return quiet();

    const body = (await request.json()) as { endpoint?: unknown; p256dh?: unknown; auth?: unknown };
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    const p256dh = typeof body.p256dh === "string" ? body.p256dh.trim() : "";
    const auth = typeof body.auth === "string" ? body.auth.trim() : "";
    if (!ENDPOINT.test(endpoint) || !KEY.test(p256dh) || !KEY.test(auth)) return quiet();

    const admin = createAdminClient();
    if (admin) {
      await admin.from("push_subscriptions").delete().eq("endpoint", endpoint);
      await admin.from("push_subscriptions").insert({ user_id: me, endpoint, p256dh, auth });
      return quiet();
    }

    await session.from("push_subscriptions").upsert(
      { user_id: me, endpoint, p256dh, auth },
      { onConflict: "user_id,endpoint" },
    );
    return quiet();
  } catch {
    return quiet();
  }
}
