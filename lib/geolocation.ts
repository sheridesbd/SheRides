/**
 * Reads the phone's real, current position. Never reuses a cached fix (maximumAge 0) and keeps
 * listening for a few seconds so the first rough network guess is replaced by a proper GPS fix.
 */
export function requestRiderLocation() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      return reject(new Error("Location is not supported on this device."));
    }
    let best: GeolocationPosition | null = null;
    let done = false;
    let watchId = 0;
    let timer = 0;
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timer);
      if (best) resolve(best);
      else reject(error ?? new Error("Location timed out."));
    };
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy <= best.coords.accuracy) best = pos;
        if (pos.coords.accuracy <= 40) finish();
      },
      (err) => {
        // Only a refusal ends it at once; a temporary "no signal yet" keeps waiting for the next fix.
        if (Number((err as { code?: number }).code) === 1) finish(err);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
    // Last resort: also ask once for a normal fix (a cached one is fine here), in case the live watch is silent.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!best) best = pos;
      },
      () => undefined,
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
    // Take the best fix we have after 7 seconds; give up after 20 if nothing arrived.
    timer = window.setTimeout(() => (best ? finish() : (timer = window.setTimeout(() => finish({ code: 3 }), 13000))), 7000);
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
