/**
 * Pickup location.
 *
 * The old helper waited up to 7 seconds (then 20) for a high-accuracy GPS lock
 * and ignored cached fixes (maximumAge 0). Phones often have a network fix in
 * well under a second, so the pin now uses that first and tightens it after.
 */

const STORAGE_KEY = "sherides-last-fix";
const STORED_MAX_AGE_MS = 60 * 60 * 1000;
const QUICK_MAX_AGE_MS = 60_000;
const QUICK_TIMEOUT_MS = 4_000;
const REFINE_TIMEOUT_MS = 12_000;

export type StoredFix = { lat: number; lng: number; accuracy: number; at: number };

type GeoReader = Pick<Geolocation, "getCurrentPosition" | "watchPosition" | "clearWatch">;
type FixStorage = Pick<Storage, "getItem" | "setItem">;

export type LocateOptions = {
  /** A tighter fix after the first one. Does not delay the first result. */
  onRefine?: (position: GeolocationPosition) => void;
  signal?: AbortSignal;
  geo?: GeoReader;
  storage?: FixStorage | null;
  now?: () => number;
};

function browserGeo(): GeoReader | null {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  return navigator.geolocation;
}

function arm(ms: number, fn: () => void) {
  const handle = setTimeout(fn, ms);
  if (typeof handle === "object" && handle && "unref" in handle) handle.unref();
  return handle;
}

function browserStorage(): FixStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readStoredFix(storage: FixStorage | null = browserStorage(), now = Date.now()): StoredFix | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredFix>;
    const lat = Number(parsed.lat);
    const lng = Number(parsed.lng);
    const accuracy = Number(parsed.accuracy);
    const at = Number(parsed.at);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    if (!Number.isFinite(at) || now - at > STORED_MAX_AGE_MS || now < at) return null;
    return { lat, lng, accuracy: Number.isFinite(accuracy) ? accuracy : 1000, at };
  } catch {
    return null;
  }
}

export function writeStoredFix(position: GeolocationPosition, storage: FixStorage | null = browserStorage(), now = Date.now()) {
  if (!storage) return;
  const lat = position.coords.latitude;
  const lng = position.coords.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  try {
    const payload: StoredFix = {
      lat,
      lng,
      accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 1000,
      at: now,
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* private mode or a full disk */
  }
}

function positionFrom(fix: StoredFix): GeolocationPosition {
  const coords: GeolocationCoordinates = {
    latitude: fix.lat,
    longitude: fix.lng,
    accuracy: fix.accuracy,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
    toJSON() {
      return { latitude: fix.lat, longitude: fix.lng, accuracy: fix.accuracy };
    },
  };
  return {
    coords,
    timestamp: fix.at,
    toJSON() {
      return { coords, timestamp: fix.at };
    },
  };
}

/**
 * Resolves with the first usable fix: a stored one, then a cached or network fix.
 * A precise watch keeps running afterwards and reports improvements through onRefine.
 */
export function requestRiderLocation(options: LocateOptions = {}) {
  const geo = options.geo ?? browserGeo();
  if (!geo) return Promise.reject(new Error("Location is not supported on this device."));
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const now = options.now ?? Date.now;

  return new Promise<GeolocationPosition>((resolve, reject) => {
    let settled = false;
    let bestAccuracy = Number.POSITIVE_INFINITY;
    let watchId = 0;
    let refineTimer: ReturnType<typeof setTimeout> | null = null;
    let failTimer: ReturnType<typeof setTimeout> | null = null;

    const stopWatch = () => {
      if (watchId) geo.clearWatch(watchId);
      watchId = 0;
      if (refineTimer) clearTimeout(refineTimer);
    };

    const finishReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      stopWatch();
      if (failTimer) clearTimeout(failTimer);
      reject(error);
    };

    const publish = (position: GeolocationPosition) => {
      const { latitude, longitude, accuracy } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      writeStoredFix(position, storage, now());
      const acc = Number.isFinite(accuracy) ? accuracy : 1000;
      if (!settled) {
        settled = true;
        bestAccuracy = acc;
        if (failTimer) clearTimeout(failTimer);
        resolve(position);
        return;
      }
      if (acc <= bestAccuracy + 5) {
        bestAccuracy = Math.min(bestAccuracy, acc);
        options.onRefine?.(position);
      }
    };

    const stored = readStoredFix(storage, now());
    if (stored) publish(positionFrom(stored));

    failTimer = arm(QUICK_TIMEOUT_MS, () => {
      if (!settled) finishReject({ code: 3 });
    });

    try {
      geo.getCurrentPosition(publish, (error) => {
        if (isLocationPermissionDenied(error)) finishReject(error);
      }, { enableHighAccuracy: false, maximumAge: QUICK_MAX_AGE_MS, timeout: QUICK_TIMEOUT_MS });
    } catch (error) {
      if (!settled) finishReject(error);
    }

    try {
      watchId = geo.watchPosition(
        (position) => {
          publish(position);
          if (position.coords.accuracy <= 40) stopWatch();
        },
        (error) => {
          if (isLocationPermissionDenied(error)) finishReject(error);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: REFINE_TIMEOUT_MS },
      );
    } catch {
      /* a precise watch is optional; the quick fix still stands */
    }
    refineTimer = arm(REFINE_TIMEOUT_MS, stopWatch);

    options.signal?.addEventListener("abort", () => {
      stopWatch();
      if (failTimer) clearTimeout(failTimer);
      if (!settled) finishReject(new DOMException("aborted", "AbortError"));
    });
  });
}

export function isLocationPermissionDenied(error: unknown) {
  return Boolean(
    error && typeof error === "object" && "code" in error && Number((error as { code?: number }).code) === 1
  );
}

export function locationErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = Number((error as { code?: number }).code);
    if (code === 1) {
      return "Location permission was denied. Tap Allow when the browser asks. If no prompt appears, set SheRides Location to Allow in your browser site settings, then try again.";
    }
    if (code === 2) return "Your device could not determine its location. Turn on Location/GPS and try again.";
    if (code === 3) return "Location request timed out. Check Location/GPS and try again.";
  }
  return "Live location could not be read. Check Location/GPS and try again.";
}

/** Short Bangla line under the pickup field when GPS cannot be used. */
export function pickupLocationFallback(error: unknown) {
  if (isLocationPermissionDenied(error)) {
    return "লোকেশন বন্ধ আছে। পিকআপ লিখুন, অথবা ম্যাপে বেছে নিন।";
  }
  return "লোকেশন পেতে সময় লাগছে। পিকআপ লিখুন, অথবা ম্যাপে বেছে নিন।";
}
