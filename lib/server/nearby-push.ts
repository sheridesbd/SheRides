import { sendNotification, setVapidDetails } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readVapidConfig, ridePushContent } from "@/lib/nearby-push";

type Target = { user_id: string; endpoint: string; p256dh: string; auth: string };

type RideRow = {
  id: string;
  passenger_id: string;
  status: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  pickup_text: string | null;
  created_at: string;
};

const RIDE_PUSH_WINDOW_MS = 20 * 60 * 1000;

function configuredWebPush() {
  const vapid = readVapidConfig();
  if (!vapid) return null;
  try {
    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    return vapid;
  } catch {
    return null;
  }
}

async function claimDispatch(admin: SupabaseClient, rideId: string) {
  const claim = await admin.from("ride_push_dispatches").insert({ ride_id: rideId, recipient_count: 0 }).select("ride_id").maybeSingle();
  if (!claim.error) return "claimed" as const;
  if (claim.error.code === "23505") return "already" as const;
  if (claim.error.code === "42P01" || claim.error.code === "PGRST205") return "unmigrated" as const;
  return "skip" as const;
}

/**
 * Sends a Bangla Web Push to approved partners within 8 km of this ride.
 * Does nothing (and does not throw) when VAPID keys or the migration are missing.
 */
export async function sendNearbyRidePush(admin: SupabaseClient, ride: RideRow, passengerId: string) {
  if (!configuredWebPush()) return { sent: 0 };
  if (ride.passenger_id !== passengerId) return { sent: 0 };
  if (ride.status !== "requested") return { sent: 0 };
  if (ride.pickup_lat == null || ride.pickup_lng == null) return { sent: 0 };
  const created = Date.parse(ride.created_at);
  if (!Number.isFinite(created) || Date.now() - created > RIDE_PUSH_WINDOW_MS) return { sent: 0 };

  const targets = await admin.rpc("nearby_partner_push_targets", {
    p_lat: ride.pickup_lat,
    p_lng: ride.pickup_lng,
    p_exclude: passengerId,
  });
  if (targets.error || !Array.isArray(targets.data) || targets.data.length === 0) return { sent: 0 };

  const claim = await claimDispatch(admin, ride.id);
  if (claim === "already" || claim === "skip") return { sent: 0 };

  const content = ridePushContent(ride.pickup_text, ride.id);
  const payload = JSON.stringify(content);
  const rows = targets.data as Target[];
  const dead: string[] = [];
  const results = await Promise.all(
    rows.map(async (row) => {
      try {
        await sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 12 * 60 * 60, urgency: "high" },
        );
        return true;
      } catch (error) {
        const status = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
        if (status === 404 || status === 410) dead.push(row.endpoint);
        return false;
      }
    }),
  );
  const sent = results.filter(Boolean).length;
  if (dead.length) {
    await admin.from("push_subscriptions").delete().in("endpoint", dead);
  }
  if (sent === 0 && claim === "claimed") {
    await admin.from("ride_push_dispatches").delete().eq("ride_id", ride.id);
  } else if (claim === "claimed") {
    await admin.from("ride_push_dispatches").update({ recipient_count: sent }).eq("ride_id", ride.id);
  }
  return { sent };
}
