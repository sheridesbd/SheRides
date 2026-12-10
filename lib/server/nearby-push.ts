import { sendNotification, setVapidDetails } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { haversineKm, nearbyWindowHours, readVapidConfig, ridePushContent, ridePushContentV2 } from "@/lib/nearby-push";
import { gatePushTargets, logPushCounts } from "@/lib/push-gate";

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

// ---------------------------------------------------------------------------
// v2: fare + distance in the text, hire rides skipped, preview gate, counts-only logs.
// The v1 sendNearbyRidePush above is kept unchanged as a fallback.
// ---------------------------------------------------------------------------

export type RideRowV2 = RideRow & { kind?: string | null; fare?: number | null };

type TargetV2 = Target & { distance_km: number | null };

export type NearbyPushResult = {
  sent: number;
  status: "sent" | "dry-run" | "skipped" | "none" | "error";
  reason?: string;
};

function missingFunction(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "");
}

/** New lookup first (Online or saved within N hours, with distance). Falls back to the existing 8 km function. */
async function loadTargets(admin: SupabaseClient, ride: RideRowV2, passengerId: string) {
  const v2 = await admin.rpc("nearby_partner_push_targets_v2", {
    p_lat: ride.pickup_lat,
    p_lng: ride.pickup_lng,
    p_exclude: passengerId,
    p_window_hours: nearbyWindowHours(),
  });
  if (!v2.error && Array.isArray(v2.data)) {
    return { source: "v2" as const, rows: v2.data as TargetV2[] };
  }
  if (v2.error && !missingFunction(v2.error)) {
    logPushCounts("nearby-lookup-v2-error", { code: String(v2.error.code ?? "unknown") });
  }

  const v1 = await admin.rpc("nearby_partner_push_targets", {
    p_lat: ride.pickup_lat,
    p_lng: ride.pickup_lng,
    p_exclude: passengerId,
  });
  if (v1.error || !Array.isArray(v1.data)) {
    return { source: "v1" as const, rows: [] as TargetV2[], error: String(v1.error?.code ?? "no-data") };
  }
  const base = v1.data as Target[];
  // Distance in code from each partner's last saved fix (read only).
  const ids = [...new Set(base.map((row) => row.user_id))];
  const spots = new Map<string, { lat: number; lng: number }>();
  if (ids.length) {
    const { data } = await admin.from("user_last_locations").select("user_id, lat, lng").in("user_id", ids);
    for (const row of (data ?? []) as { user_id: string; lat: number; lng: number }[]) spots.set(row.user_id, { lat: row.lat, lng: row.lng });
  }
  const rows: TargetV2[] = base.map((row) => {
    const spot = spots.get(row.user_id);
    const distance_km =
      spot && ride.pickup_lat != null && ride.pickup_lng != null
        ? haversineKm(spot.lat, spot.lng, ride.pickup_lat, ride.pickup_lng)
        : null;
    return { ...row, distance_km };
  });
  return { source: "v1" as const, rows };
}

/**
 * Sends "নতুন রাইড · ৳{fare}" / "{x} কিমি দূরে · {pickup}" to approved partners near the pickup.
 * Outside production it sends only to PUSH_TEST_ALLOWLIST and writes nothing to the database.
 */
export async function sendNearbyRidePushV2(admin: SupabaseClient, ride: RideRowV2, passengerId: string): Promise<NearbyPushResult> {
  const live = process.env.VERCEL_ENV === "production";
  if (!configuredWebPush()) return { sent: 0, status: "skipped", reason: "vapid-missing" };
  if (ride.passenger_id !== passengerId) return { sent: 0, status: "skipped", reason: "not-owner" };
  if (ride.status !== "requested") return { sent: 0, status: "skipped", reason: "not-requested" };
  if (ride.kind === "hire") return { sent: 0, status: "skipped", reason: "hire" };
  if (ride.pickup_lat == null || ride.pickup_lng == null) return { sent: 0, status: "skipped", reason: "no-pickup" };
  const created = Date.parse(ride.created_at);
  if (!Number.isFinite(created) || Date.now() - created > RIDE_PUSH_WINDOW_MS) return { sent: 0, status: "skipped", reason: "too-old" };

  const found = await loadTargets(admin, ride, passengerId);
  if ("error" in found && found.error) {
    logPushCounts("nearby-push", { source: found.source, targets: 0, error: found.error });
    return { sent: 0, status: "error", reason: "lookup-failed" };
  }
  const gate = gatePushTargets(found.rows);
  if (!found.rows.length) {
    logPushCounts("nearby-push", { source: found.source, mode: gate.mode, targets: 0 });
    return { sent: 0, status: "none", reason: "no-partners" };
  }

  // Duplicate guard writes a row, so it only runs in production.
  let claim: Awaited<ReturnType<typeof claimDispatch>> | "preview" = "preview";
  if (live) {
    claim = await claimDispatch(admin, ride.id);
    if (claim === "already" || claim === "skip") return { sent: 0, status: "skipped", reason: `claim-${claim}` };
  }

  if (gate.mode === "dry-run") {
    logPushCounts("nearby-push", { source: found.source, mode: "dry-run", targets: found.rows.length, sent: 0, held: gate.held });
    return { sent: 0, status: "dry-run", reason: "preview-gate" };
  }

  const dead: string[] = [];
  const results = await Promise.all(
    gate.allowed.map(async (row) => {
      const payload = JSON.stringify(
        ridePushContentV2({ rideId: ride.id, pickup: ride.pickup_text, fare: ride.fare ?? null, distanceKm: row.distance_km }),
      );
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
  if (live) {
    // Same clean-up as v1: an expired subscription (404/410) is removed so it is not retried forever.
    if (dead.length) await admin.from("push_subscriptions").delete().in("endpoint", dead);
    if (sent === 0 && claim === "claimed") {
      await admin.from("ride_push_dispatches").delete().eq("ride_id", ride.id);
    } else if (claim === "claimed") {
      await admin.from("ride_push_dispatches").update({ recipient_count: sent }).eq("ride_id", ride.id);
    }
  }
  logPushCounts("nearby-push", {
    source: found.source,
    mode: gate.mode,
    targets: found.rows.length,
    allowed: gate.allowed.length,
    sent,
    failed: gate.allowed.length - sent,
    expired: dead.length,
  });
  return { sent, status: "sent" };
}
