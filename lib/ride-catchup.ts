import { haversineKm, NEARBY_RADIUS_KM, type GeoPoint } from "./nearby-push";

/** Requests newer than this are offered when the rider opens or returns to the app. */
export const CATCHUP_MAX_AGE_MS = 30 * 60 * 1000;

/** Seen ids are remembered for a day so the same request never alerts twice. */
export const SEEN_TTL_MS = 24 * 60 * 60 * 1000;

const SEEN_KEY = "sherides-seen-ride-alerts";
const SEEN_MAX = 200;

export type PendingRide = {
  id: string;
  kind: string;
  status: string;
  rider_id: string | null;
  passenger_id: string;
  pickup_text: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  fare: number | null;
  created_at: string;
};

export type NearbyPending = PendingRide & { distanceKm: number };

/** Open, unassigned, not hire, not hers, recent, inside 8 km. Nearest first. */
export function pickNearbyPending(
  rides: PendingRide[],
  me: GeoPoint,
  myId: string,
  now = Date.now(),
): NearbyPending[] {
  return rides
    .filter((ride) => ride.status === "requested" && !ride.rider_id && ride.kind !== "hire" && ride.passenger_id !== myId)
    .filter((ride) => {
      const created = Date.parse(ride.created_at);
      return Number.isFinite(created) && now - created <= CATCHUP_MAX_AGE_MS;
    })
    .filter((ride) => ride.pickup_lat != null && ride.pickup_lng != null)
    .map((ride) => ({ ...ride, distanceKm: haversineKm(me.lat, me.lng, ride.pickup_lat as number, ride.pickup_lng as number) }))
    .filter((ride) => ride.distanceKm <= NEARBY_RADIUS_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export type SeenMap = Record<string, number>;

export function pruneSeen(seen: SeenMap, now = Date.now()): SeenMap {
  const kept = Object.entries(seen)
    .filter(([, at]) => Number.isFinite(at) && now - at < SEEN_TTL_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, SEEN_MAX);
  return Object.fromEntries(kept);
}

export function readSeen(storage: Pick<Storage, "getItem"> | null | undefined, now = Date.now()): SeenMap {
  try {
    const raw = storage?.getItem(SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!parsed || typeof parsed !== "object") return {};
    return pruneSeen(parsed as SeenMap, now);
  } catch {
    return {};
  }
}

export function markSeen(storage: Pick<Storage, "getItem" | "setItem"> | null | undefined, ids: string[], now = Date.now()) {
  const seen = readSeen(storage, now);
  for (const id of ids) seen[id] = now;
  try {
    storage?.setItem(SEEN_KEY, JSON.stringify(pruneSeen(seen, now)));
  } catch {
    /* private mode: alerts may repeat, never break */
  }
  return seen;
}

export function unseen<T extends { id: string }>(rides: T[], seen: SeenMap) {
  return rides.filter((ride) => !seen[ride.id]);
}
