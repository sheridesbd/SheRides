import { NextResponse } from "next/server";
import { tooManyAttempts } from "@/lib/server/rate-limit";
import { sendNearbyRidePushV2 } from "@/lib/server/nearby-push";
import { logPushCounts } from "@/lib/push-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RIDE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quiet(sent = 0, httpStatus = 200) {
  // Same body shape as before ({ ok, sent }); the HTTP status now tells the truth for logs.
  return NextResponse.json({ ok: httpStatus < 400, sent }, { status: httpStatus });
}

/**
 * After a member requests a ride, notify approved partners inside 8 km.
 * Missing VAPID keys, a missing migration, or a bad id never throw.
 */
export async function POST(request: Request) {
  try {
    const session = await createServerSupabase();
    const admin = createAdminClient();
    if (!session || !admin) {
      logPushCounts("nearby-notify", { status: "not-configured" });
      return quiet(0, 503);
    }
    const { data } = await session.auth.getUser();
    const me = data.user?.id;
    if (!me) return NextResponse.json({ ok: false }, { status: 401 });
    if (tooManyAttempts(`nearby-push:${me}`, 12, 10 * 60 * 1000)) return quiet(0, 429);

    const body = (await request.json()) as { rideId?: unknown };
    const rideId = typeof body.rideId === "string" ? body.rideId : "";
    if (!RIDE_ID.test(rideId)) return quiet(0, 400);

    const { data: ride, error } = await admin
      .from("go_rides")
      .select("id, passenger_id, status, kind, fare, pickup_lat, pickup_lng, pickup_text, created_at")
      .eq("id", rideId)
      .maybeSingle();
    if (error) {
      logPushCounts("nearby-notify", { status: "ride-read-failed", code: String(error.code ?? "unknown") });
      return quiet(0, 500);
    }
    if (!ride) return quiet(0, 404);

    const result = await sendNearbyRidePushV2(admin, ride, me);
    logPushCounts("nearby-notify", { status: result.status, reason: result.reason ?? "", sent: result.sent });
    return quiet(result.sent, result.status === "error" ? 502 : 200);
  } catch {
    logPushCounts("nearby-notify", { status: "exception" });
    return quiet(0, 500);
  }
}
