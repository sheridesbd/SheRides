import type { SupabaseClient } from "@supabase/supabase-js";
import { ENABLE_CAR } from "./features";
import { prepareUpload } from "./image-policy";

export type GoRole = "passenger" | "rider";
export type GoAppStatus = "pending" | "approved" | "rejected" | "suspended";
export type GoRideKind = "now" | "scheduled" | "hire";
export type GoRideStatus = "requested" | "accepted" | "in_progress" | "completed" | "cancelled";
export type GoService = "ev_bike" | "racing_bike" | "moto_155" | "scooter_light";

export type GoApplication = {
  id: string;
  user_id: string;
  role: GoRole;
  status: GoAppStatus;
  admin_notes: string | null;
  created_at: string;
};

export type GoRide = {
  id: string;
  passenger_id: string;
  rider_id: string | null;
  kind: GoRideKind;
  /** Set once the service-fare migration is applied. Older rows omit it. */
  service?: GoService | null;
  status: GoRideStatus;
  pickup_text: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  drop_text: string | null;
  drop_lat: number | null;
  drop_lng: number | null;
  distance_km: number | null;
  hire_hours: number | null;
  scheduled_at: string | null;
  fare: number;
  payment_method: "cash" | "bkash" | "nagad";
  payment_status?: "unpaid" | "claimed" | "confirmed";
  bkash_trx_id?: string | null;
  note: string | null;
  rider_lat: number | null;
  rider_lng: number | null;
  rider_seen_at: string | null;
  landmark_photo_path?: string | null;
  landmark_photo_at?: string | null;
  passenger_rating: number | null;
  rider_rating: number | null;
  cancel_reason: string | null;
  created_at: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
};

export type GoPlace = { label: string; lat: number; lng: number };

export type FareTier = "premium" | "economical";

/**
 * Mirrors the rows seeded in public.go_fare_rates
 * (supabase/migrations/20261115120000_go_service_fare.sql).
 * The booking screen uses these numbers until that table is installed,
 * then replaces them with go_list_fare_rates().
 */
export type FareRate = {
  id: GoService;
  label: string;
  detail: string;
  tier: FareTier;
  slabKm: number;
  basePerKm: number;
  extraPerKm: number;
  waitingPerMinute: number;
  /** Minutes of pickup wait included before the per-minute fee. */
  waitingGraceMinutes: number;
  icon: string;
  pickupMin: number;
};

export const FARE_RATES: FareRate[] = [
  {
    id: "ev_bike",
    label: "EV Bikes",
    detail: "Electric motorcycles and scooters",
    tier: "premium",
    slabKm: 5,
    basePerKm: 30,
    extraPerKm: 20,
    waitingPerMinute: 1.5,
    waitingGraceMinutes: 3,
    icon: "electric_moped",
    pickupMin: 3,
  },
  {
    id: "racing_bike",
    label: "Racing Bikes",
    detail: "High-performance sports bikes",
    tier: "premium",
    slabKm: 5,
    basePerKm: 30,
    extraPerKm: 20,
    waitingPerMinute: 1.5,
    waitingGraceMinutes: 3,
    icon: "sports_motorsports",
    pickupMin: 4,
  },
  {
    id: "moto_155",
    label: "Motorcycles (155cc)",
    detail: "155cc",
    tier: "premium",
    slabKm: 5,
    basePerKm: 30,
    extraPerKm: 20,
    waitingPerMinute: 1.5,
    waitingGraceMinutes: 3,
    icon: "two_wheeler",
    pickupMin: 5,
  },
  {
    id: "scooter_light",
    label: "Scooters & Light Bikes",
    detail: "125cc and 113cc",
    tier: "economical",
    slabKm: 5,
    basePerKm: 30,
    extraPerKm: 15,
    waitingPerMinute: 1.5,
    waitingGraceMinutes: 3,
    icon: "moped",
    pickupMin: 4,
  },
];

export const RIDE_SERVICES = FARE_RATES;

export const SERVICE_LABEL: Record<GoService, string> = {
  ev_bike: "SheRides EV Green",
  racing_bike: "SheRides Racing Sport",
  moto_155: "SheRides Moto 155cc",
  scooter_light: "SheRides Scooty 113cc–125cc",
};

/** Marketing copy for the sanctuary fleet cards. Fares still come from FARE_RATES. */
export const FLEET_COPY: Record<GoService, { title: string; badge: string; blurb: string; perk: string }> = {
  ev_bike: {
    title: "SheRides EV Green",
    badge: "Eco EV",
    blurb: "Electric Motorcycle & Scooter • Silent & zero-emission",
    perk: "Clean helmet",
  },
  racing_bike: {
    title: "SheRides Racing Sport",
    badge: "Premium Speed",
    blurb: "R15 / Gixxer SF • Premium high-performance tier",
    perk: "Helmet",
  },
  moto_155: {
    title: "SheRides Moto 155cc",
    badge: "Standard 155cc",
    blurb: "FZ-S / Pulsar NS160 • Standard base performance tier",
    perk: "Helmet",
  },
  scooter_light: {
    title: "SheRides Scooty 113cc–125cc",
    badge: "Economical",
    blurb: "Activa / RayZR / Pleasure+ • Most economical commuter tier",
    perk: "Sanitized helmet",
  },
};

const SERVICES = new Set<string>(FARE_RATES.map((rate) => rate.id));

/** Booking cards. Car catalog rows stay in the database and return when ENABLE_CAR is true. */
export function bookableRates<T extends { id: string; label: string }>(rates: T[]): T[] {
  if (ENABLE_CAR) return rates;
  return rates.filter((rate) => rate.id !== "car" && !/\bcar\b/i.test(rate.label));
}

export function rateFor(service: GoService | string | null | undefined, rates: FareRate[] = FARE_RATES) {
  return rates.find((rate) => rate.id === service) ?? rates[0] ?? FARE_RATES[0];
}

export function serviceLabel(service: string | null | undefined) {
  if (!service || !SERVICES.has(service)) return null;
  return SERVICE_LABEL[service as GoService];
}

/**
 * Fare charged by the original `go_fare()` still installed in production
 * (supabase/migrations/20261108090000_sherides_go.sql): ৳70 minimum, else ৳30 + ৳14/km.
 * The booking screen uses this until `go_list_fare_rates()` exists.
 */
export function legacyDistanceFare(distanceKm: number) {
  const km = Math.max(0, distanceKm);
  return Math.max(70, Math.round(30 + 14 * km));
}

/** Keep the rider's own note when a vehicle preference is attached. Never cut the note to make room for the tag. */
export function rideNoteWithPreference(preference: string, userNote: string, max = 300) {
  const note = userNote.trim();
  const tag = preference.trim();
  if (!tag) return note.slice(0, max) || null;
  if (!note) return tag.slice(0, max);
  const joiner = " · ";
  if (tag.length + joiner.length + note.length <= max) return `${tag}${joiner}${note}`;
  return note.slice(0, max);
}

/** Distance fare from a stored rate. 5 km is ৳150. Premium extra is ৳20/km, economical is ৳15/km. */
export function distanceFare(distanceKm: number, service: GoService | string = "ev_bike", rates: FareRate[] = FARE_RATES) {
  const rate = rateFor(service, rates);
  const km = Math.max(0, distanceKm);
  const raw =
    km <= rate.slabKm
      ? rate.basePerKm * km
      : rate.slabKm * rate.basePerKm + rate.extraPerKm * (km - rate.slabKm);
  return Math.round(raw);
}

/** Potential waiting charge from the stored per-minute rate. Not included in the distance fare. */
export function waitingFee(minutes: number, service: GoService | string = "ev_bike", rates: FareRate[] = FARE_RATES) {
  const perMinute = rateFor(service, rates).waitingPerMinute;
  return Math.round(Math.max(0, minutes) * perMinute * 100) / 100;
}

export function estimateFare(kind: GoRideKind, distanceKm: number | null, hireHours: number | null, service: GoService | string = "ev_bike", rates: FareRate[] = FARE_RATES) {
  if (kind === "hire") return 250 * Math.max(1, hireHours ?? 1);
  return distanceFare(distanceKm ?? 0, service, rates);
}

export function estimateServiceFare(service: GoService, kind: GoRideKind, distanceKm: number | null, hireHours: number | null, rates: FareRate[] = FARE_RATES) {
  return estimateFare(kind, distanceKm, hireHours, service, rates);
}

type FareCatalogRow = {
  service: string;
  label: string;
  tier: string;
  slab_km: number | string;
  base_per_km: number | string;
  extra_per_km: number | string;
  waiting_per_minute: number | string;
  waiting_grace_minutes?: number | string | null;
};

/** Turn go_list_fare_rates() rows into the same shape the booking screen calculates with. */
export function ratesFromCatalog(rows: FareCatalogRow[] | null | undefined): FareRate[] {
  if (!rows?.length) return FARE_RATES;
  const merged: FareRate[] = [];
  for (const row of rows) {
    if (!SERVICES.has(row.service)) continue;
    if (row.tier !== "premium" && row.tier !== "economical") continue;
    const local = FARE_RATES.find((rate) => rate.id === row.service)!;
    merged.push({
      ...local,
      label: row.label || local.label,
      tier: row.tier,
      slabKm: Number(row.slab_km),
      basePerKm: Number(row.base_per_km),
      extraPerKm: Number(row.extra_per_km),
      waitingPerMinute: Number(row.waiting_per_minute),
      waitingGraceMinutes: row.waiting_grace_minutes == null ? local.waitingGraceMinutes : Number(row.waiting_grace_minutes),
    });
  }
  return merged.length ? merged : FARE_RATES;
}

/** Typical minutes until pickup, plus a road-time estimate once a destination exists. */
export function estimatePickupMinutes(service: GoService, distanceKm: number | null) {
  const base = RIDE_SERVICES.find((item) => item.id === service)?.pickupMin ?? 4;
  if (distanceKm == null) return base;
  return base + Math.min(8, Math.round(distanceKm / 4));
}

export function estimateTripMinutes(_service: GoService, distanceKm: number | null) {
  if (distanceKm == null) return null;
  return Math.max(4, Math.round((distanceKm / 26) * 60));
}

/** Mirrors public.go_distance_km: straight line x 1.3 for Dhaka roads. */
export function roadKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3 * 100) / 100;
}

/** Free address search (OpenStreetMap Nominatim), limited to Bangladesh. */
type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; street?: string; housenumber?: string; district?: string; city?: string; county?: string; state?: string; countrycode?: string };
};

function photonLabel(p: PhotonFeature["properties"]) {
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const parts = [p.name, street !== p.name ? street : "", p.district, p.city ?? p.county].filter(Boolean) as string[];
  return Array.from(new Set(parts)).slice(0, 3).join(", ");
}

/** Bangladesh bounding box: keeps suggestions inside the country. */
const BD_BBOX = "88.0,20.5,92.7,26.7";

type SavedPlace = { name: string; area: string | null; lat: number; lng: number };
let savedPlacesCache: { at: number; rows: SavedPlace[] } | null = null;

/** SheRides' own places (staff-pinned shops/offices), cached for 5 minutes. */
async function loadSheRidesPlaces(): Promise<SavedPlace[]> {
  if (savedPlacesCache && Date.now() - savedPlacesCache.at < 5 * 60_000) return savedPlacesCache.rows;
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    if (!supabase) return [];
    const { data, error } = await supabase.from("go_places").select("name, area, lat, lng").eq("active", true).limit(1000);
    const rows = error ? [] : ((data ?? []) as SavedPlace[]);
    savedPlacesCache = { at: Date.now(), rows };
    return rows;
  } catch {
    return [];
  }
}

export function clearSheRidesPlacesCache() {
  savedPlacesCache = null;
}

const norm = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

/** Every typed word must start a word in the place's name or area ("yam tej" finds "Yamaha Flagship Center, Tejgaon"). */
export function matchSaved(rows: SavedPlace[], query: string): GoPlace[] {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  return rows
    .filter((row) => {
      const hay = ` ${norm(`${row.name} ${row.area ?? ""}`)}`;
      return words.every((w) => hay.includes(` ${w}`));
    })
    .slice(0, 4)
    .map((row) => ({ label: [row.name, row.area].filter(Boolean).join(", "), lat: row.lat, lng: row.lng }));
}

async function photonSearch(q: string, center: { lat: number; lng: number }, signal?: AbortSignal): Promise<GoPlace[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${center.lat}&lon=${center.lng}&limit=8&bbox=${BD_BBOX}`;
  const response = await fetch(url, { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  return (data.features ?? [])
    .filter((f) => !f.properties.countrycode || f.properties.countrycode === "BD")
    .map((f) => ({ label: photonLabel(f.properties), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }))
    .filter((row) => row.label && !seen.has(row.label) && seen.add(row.label));
}

async function nominatimSearch(q: string, signal?: AbortSignal): Promise<GoPlace[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=bd&limit=6&accept-language=en,bn&q=${encodeURIComponent(q)}`;
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const rows = (await response.json()) as Array<{ display_name: string; lat: string; lon: string }>;
  return rows.map((row) => ({ label: row.display_name.split(", ").slice(0, 4).join(", "), lat: Number(row.lat), lng: Number(row.lon) }));
}

/**
 * Place search for pickup / destination:
 *   1. SheRides places pinned by staff (shops and offices public maps miss)
 *   2. Photon (OpenStreetMap, works while typing, typo-tolerant) biased to the pickup area
 *   3. Nominatim
 *   4. If nothing matches the full text, the last words alone (e.g. "... tejgaon" -> Tejgaon) as "near" results
 */
function withTimeout<T>(work: Promise<T>, ms: number, fallback: T, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        if ((err as Error)?.name === "AbortError") reject(err);
        else resolve(fallback);
      },
    );
  });
}

export async function searchPlaces(query: string, signal?: AbortSignal, near?: { lat: number; lng: number } | null): Promise<GoPlace[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const center = near ?? { lat: 23.78, lng: 90.4 };
  const savedPromise = loadSheRidesPlaces().then((rows) => matchSaved(rows, q)).catch(() => [] as GoPlace[]);
  const photonPromise = photonSearch(q, center, signal).catch((err) => {
    if ((err as Error)?.name === "AbortError") throw err;
    return [] as GoPlace[];
  });
  // A slow staff list or a stuck map server must not hide the other results.
  const [saved, photon] = await Promise.all([
    withTimeout(savedPromise, 500, [] as GoPlace[], signal),
    withTimeout(photonPromise, 1200, [] as GoPlace[], signal),
  ]);
  let rows = [...saved, ...photon];
  if (!rows.length) rows = await withTimeout(nominatimSearch(q, signal).catch(() => [] as GoPlace[]), 1500, [] as GoPlace[], signal);
  if (!rows.length && !signal?.aborted) {
    const words = q.split(/\s+/).filter(Boolean);
    for (const take of [2, 1]) {
      if (words.length <= take) continue;
      const tail = words.slice(-take).join(" ");
      const loose = await withTimeout(photonSearch(tail, center, signal).catch(() => [] as GoPlace[]), 800, [] as GoPlace[], signal);
      if (loose.length) {
        rows = loose.slice(0, 4).map((row) => ({ ...row, label: `${row.label} (কাছাকাছি)` }));
        break;
      }
    }
  }
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.label) && seen.add(row.label)).slice(0, 7);
}

/** Top suggestion, or a geocoded typed address. Null only when nothing in Bangladesh matches. */
export async function geocodeAddress(query: string, near?: { lat: number; lng: number } | null): Promise<GoPlace | null> {
  const rows = await searchPlaces(query, undefined, near);
  return rows[0] ?? null;
}

const REVERSE_TIMEOUT_MS = 2_500;
const REVERSE_DEBOUNCE_MS = 400;
let reverseTimer: ReturnType<typeof setTimeout> | null = null;
let reverseJob: { lat: number; lng: number; waiters: Array<(label: string) => void> } | null = null;

function coordinateLabel(lat: number, lng: number) {
  return `আপনার অবস্থান (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
}

async function fetchReverseLabel(lat: number, lng: number, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=en,bn&zoom=17&lat=${lat}&lon=${lng}`;
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (!response.ok) throw new Error("reverse failed");
    const row = (await response.json()) as { display_name?: string };
    if (row.display_name) return row.display_name.split(", ").slice(0, 4).join(", ");
  } catch {
    /* timeout or network: the pin is already on the map */
  } finally {
    clearTimeout(timer);
  }
  return coordinateLabel(lat, lng);
}

/**
 * Address for a pin. Calls within 400ms share one lookup, and each lookup
 * gives up after 2.5s so the booking screen never waits on the geocoder.
 */
export function reversePlace(lat: number, lng: number, timeoutMs = REVERSE_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve) => {
    if (!reverseJob) reverseJob = { lat, lng, waiters: [] };
    reverseJob.lat = lat;
    reverseJob.lng = lng;
    reverseJob.waiters.push(resolve);
    if (reverseTimer) clearTimeout(reverseTimer);
    reverseTimer = setTimeout(() => {
      const job = reverseJob;
      reverseJob = null;
      reverseTimer = null;
      if (!job) return;
      void fetchReverseLabel(job.lat, job.lng, timeoutMs).then((label) => {
        for (const waiter of job.waiters) waiter(label);
      });
    }, REVERSE_DEBOUNCE_MS);
  });
}

export function mapsLink(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function directionsLink(from: { lat: number; lng: number } | null, to: { lat: number; lng: number }) {
  const origin = from ? `&origin=${from.lat},${from.lng}` : "";
  return `https://www.google.com/maps/dir/?api=1${origin}&destination=${to.lat},${to.lng}&travelmode=two-wheeler`;
}

export const RIDE_STATUS_LABEL: Record<GoRideStatus, string> = {
  requested: "Finding a rider",
  accepted: "Rider on the way",
  in_progress: "On the ride",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const KIND_LABEL: Record<GoRideKind, string> = {
  now: "Ride now",
  scheduled: "Pre-booked",
  hire: "Hire",
};

export function formatTaka(value: number) {
  const rounded = Math.round(value * 100) / 100;
  const whole = Math.abs(rounded - Math.round(rounded)) < 0.001;
  return `৳${rounded.toLocaleString("en-BD", whole ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatWhen(iso: string | null) {
  if (!iso) return "As soon as possible";
  return new Date(iso).toLocaleString("en-BD", {
    timeZone: "Asia/Dhaka",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}


/** Upload one private document into verifications/<uid>/go/... and return its storage path. */
export async function uploadGoDocument(supabase: SupabaseClient, userId: string, file: File, label: string) {
  let prepared: File;
  try {
    prepared = await prepareUpload(file, "document");
  } catch (err) {
    throw new Error(`${label}: ${err instanceof Error ? err.message : "use a JPG, PNG, WebP photo or a PDF."}`);
  }
  file = prepared;
  const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/go/${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("verifications").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`${label}: ${error.message}`);
  return path;
}

/** Turn database errors into one readable line. */
export function goErrorMessage(error: unknown) {
  const message = error && typeof error === "object" && "message" in error ? String((error as { message: string }).message) : "";
  if (/could not find the function|schema cache|does not exist|PGRST202|PGRST205/i.test(message)) {
    return "Ride booking is still being set up. Please try again later.";
  }
  return message || "Something went wrong. Please try again.";
}

/** Owner's fare chart (18 Nov 2026). Must match public.sr_fare in the database. */
export function sheRidesFare(kind: GoRideKind, km: number | null, hireHours: number | null): number | null {
  if (kind === "hire") return 300 * Math.max(1, hireHours ?? 1);
  if (km == null) return null;
  if (kind === "scheduled") {
    const k = Math.ceil(km);
    if (k <= 2) return 100;
    if (k <= 6) return [120, 150, 180, 210][k - 3];
    return 210 + 20 * (k - 6);
  }
  return Math.max(30, Math.round(30 * km));
}

/** Waiting charge per minute shown to riders. */
export const WAITING_PER_MINUTE: Record<GoRideKind, number> = { now: 2, scheduled: 1.5, hire: 1.5 };

export type RoadRoute = { points: [number, number][]; km: number; minutes: number };

const routeCache = new Map<string, RoadRoute | null>();

/** Road-following route between two points (OSRM, no API key). Returns null when no router answers. */
export async function roadRoute(from: { lat: number; lng: number }, to: { lat: number; lng: number }, signal?: AbortSignal): Promise<RoadRoute | null> {
  const coords = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  if (routeCache.has(coords)) return routeCache.get(coords) ?? null;
  const urls = [
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=full&geometries=geojson`,
    `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) continue;
      const json = (await res.json()) as { routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
      const r = json.routes?.[0];
      if (!r || r.geometry.coordinates.length < 2) continue;
      const route: RoadRoute = {
        points: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        km: Math.round((r.distance / 1000) * 10) / 10,
        minutes: Math.max(1, Math.round(r.duration / 60)),
      };
      routeCache.set(coords, route);
      return route;
    } catch (error) {
      if ((error as Error).name === "AbortError") return null;
    }
  }
  return null;
}
