/** Straight-line radius for a ride request. Matches push_haversine_km in SQL. */
export const NEARBY_RADIUS_KM = 8;

/** Fixes older than this are ignored. Matches the SQL interval of 30 minutes. */
export const LOCATION_MAX_AGE_MS = 30 * 60 * 1000;

export type GeoPoint = { lat: number; lng: number };

export type PartnerFix = GeoPoint & {
  userId: string;
  updatedAt: number;
  endpoint: string;
};

/** Haversine distance in kilometres. Same formula as public.push_haversine_km. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function offsetNorth(origin: GeoPoint, km: number): GeoPoint {
  return { lat: origin.lat + km / 111.32, lng: origin.lng };
}

/**
 * Partners who should get a Web Push for a pickup.
 * Approved-rider filtering happens in SQL (nearby_partner_push_targets).
 * This copy is the same 8 km / 30 minute / exclude-requester rule, used by tests.
 */
export function selectNearbyPartners(partners: PartnerFix[], origin: GeoPoint, excludeUserId: string, now = Date.now()) {
  return partners.filter((partner) => {
    if (partner.userId === excludeUserId) return false;
    if (!partner.endpoint) return false;
    if (now - partner.updatedAt >= LOCATION_MAX_AGE_MS) return false;
    return haversineKm(partner.lat, partner.lng, origin.lat, origin.lng) <= NEARBY_RADIUS_KM;
  });
}

export function partnerRequestPath(rideId: string) {
  return `/?flow=partner&request=${encodeURIComponent(rideId)}`;
}

export function ridePushContent(pickup: string | null | undefined, rideId: string) {
  const place = (pickup ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return {
    title: "নতুন রাইড রিকোয়েস্ট",
    body: place
      ? `${place} — আপনার ৮ কিমির মধ্যে রাইড চাইছে। চাপুন, রিকোয়েস্ট খুলবে।`
      : "আপনার ৮ কিমির মধ্যে কেউ রাইড চাইছে। চাপুন, রিকোয়েস্ট খুলবে।",
    url: partnerRequestPath(rideId),
    tag: `ride-${rideId}`,
  };
}

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

/** Missing or blank VAPID settings mean the feature stays off. */
export function readVapidConfig(env: Record<string, string | undefined> = process.env): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey || !privateKey || !subject) return null;
  if (!subject.startsWith("mailto:") && !subject.startsWith("https://")) return null;
  return { publicKey, privateKey, subject };
}

/** Default hours a saved rider location still counts for the v2 lookup (Online riders always count). */
export const NEARBY_LOCATION_WINDOW_HOURS = 6;

/** NEARBY_LOCATION_WINDOW_HOURS env var, clamped to 1–24 hours. */
export function nearbyWindowHours(env: Record<string, string | undefined> = process.env) {
  const raw = Number.parseFloat(env.NEARBY_LOCATION_WINDOW_HOURS ?? "");
  if (!Number.isFinite(raw)) return NEARBY_LOCATION_WINDOW_HOURS;
  return Math.min(24, Math.max(1, Math.round(raw)));
}

/** "120" style fare with the taka sign, same grouping as formatTaka in lib/go.ts. */
export function rideFareLabel(fare: number | null | undefined) {
  const value = Number(fare);
  if (!Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value);
  return `৳${rounded.toLocaleString("en-BD", { maximumFractionDigits: 0 })}`;
}

/** Distance to one decimal, e.g. "2.4". */
export function rideDistanceLabel(km: number | null | undefined) {
  const value = Number(km);
  if (km == null || !Number.isFinite(value) || value < 0) return null;
  return value.toFixed(1);
}

export type RideAlertInput = {
  rideId: string;
  pickup: string | null | undefined;
  fare: number | null | undefined;
  distanceKm: number | null | undefined;
};

/**
 * v2 ride alert text. Title "নতুন রাইড · ৳{fare}", body "{x} কিমি দূরে · {pickup}".
 * The old ridePushContent stays for the v1 path.
 */
export function rideAlertText(input: RideAlertInput) {
  const fare = rideFareLabel(input.fare);
  const km = rideDistanceLabel(input.distanceKm);
  const place = (input.pickup ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const title = fare ? `নতুন রাইড · ${fare}` : "নতুন রাইড";
  const where = km ? `${km} কিমি দূরে` : "৮ কিমির মধ্যে";
  const body = place ? `${where} · ${place}` : where;
  return { title, body };
}

export function ridePushContentV2(input: RideAlertInput) {
  const { title, body } = rideAlertText(input);
  return {
    title,
    body,
    url: partnerRequestPath(input.rideId),
    tag: `ride-${input.rideId}`,
    rideId: input.rideId,
    kind: "ride-request" as const,
  };
}
