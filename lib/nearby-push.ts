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
