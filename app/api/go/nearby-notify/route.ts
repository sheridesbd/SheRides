import { NextResponse } from "next/server";
import { tooManyAttempts } from "@/lib/server/rate-limit";
import { sendNearbyRidePush } from "@/lib/server/nearby-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RIDE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quiet(sent = 0) {
  return NextResponse.json({ ok: true, sent });
}

/**
 * After a member requests a ride, notify approved partners inside 8 km.
 * Missing VAPID keys, a missing migration, or a bad id never throw.
 */
export async function POST(request: Request) {
  try {
    const session = await createServerSupabase();
    const admin = createAdminClient();
    if (!session || !admin) return quiet();
    const { data } = await session.auth.getUser();
    const me = data.user?.id;
    if (!me) return NextResponse.json({ ok: false }, { status: 401 });
    if (tooManyAttempts(`nearby-push:${me}`, 12, 10 * 60 * 1000)) return quiet();

    const body = (await request.json()) as { rideId?: unknown };
    const rideId = typeof body.rideId === "string" ? body.rideId : "";
    if (!RIDE_ID.test(rideId)) return quiet();

    const { data: ride, error } = await admin
      .from("go_rides")
      .select("id, passenger_id, status, pickup_lat, pickup_lng, pickup_text, created_at")
      .eq("id", rideId)
      .maybeSingle();
    if (error || !ride) return quiet();

    const result = await sendNearbyRidePush(admin, ride, me);
    return quiet(result.sent);
  } catch {
    return quiet();
  }
}
