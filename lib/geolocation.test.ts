import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { isLocationPermissionDenied, locationErrorMessage, pickupLocationFallback, requestRiderLocation, type LocateOptions } from "./geolocation";
import { reversePlace } from "./go";

type Geo = NonNullable<LocateOptions["geo"]>;

function memory(): NonNullable<LocateOptions["storage"]> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function fake(lat: number, lng: number, accuracy: number): GeolocationPosition {
  const coords = {
    latitude: lat,
    longitude: lng,
    accuracy,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
    toJSON() {
      return { latitude: lat, longitude: lng, accuracy };
    },
  };
  return { coords, timestamp: Date.now(), toJSON() { return { coords, timestamp: Date.now() }; } } as GeolocationPosition;
}

/** The pickup helper before this change: a coarse fix was kept until 7s unless it was already within 40m. */
function legacyPickup(geo: Geo) {
  return new Promise<number>((resolve, reject) => {
    let best: number | null = null;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      if (best != null) resolve(best);
      else reject(error ?? { code: 3 });
    };
    geo.watchPosition(
      (pos) => {
        if (best == null || pos.coords.accuracy <= best) best = pos.coords.accuracy;
        if (pos.coords.accuracy <= 40) finish();
      },
      (err) => {
        if (Number(err.code) === 1) finish(err);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
    geo.getCurrentPosition(
      (pos) => {
        if (best == null) best = pos.coords.accuracy;
      },
      () => undefined,
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
    timer = setTimeout(() => {
      if (best != null) finish();
      else timer = setTimeout(() => finish({ code: 3 }), 13_000);
    }, 7_000);
  });
}

test("Permissions-Policy allows same-origin geolocation, microphone and camera only", () => {
  const config = readFileSync(new URL("../next.config.mjs", import.meta.url), "utf8");
  assert.match(config, /geolocation=\(self\)/);
  assert.match(config, /microphone=\(self\)/);
  // NID / selfie photos need the camera on our own pages; third-party frames stay blocked.
  assert.match(config, /camera=\(self\)/);
  assert.doesNotMatch(config, /camera=\(\)[, ]/);
  assert.doesNotMatch(config, /camera=\*/);
  assert.doesNotMatch(config, /geolocation=\(\)[, ]/);
});

test("a coarse pickup fix used to stay hidden for 7 seconds", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let shown = false;
    const geo: Geo = {
      getCurrentPosition(success) {
        setTimeout(() => success(fake(23.78, 90.41, 800)), 200);
      },
      watchPosition() {
        return 1;
      },
      clearWatch() {
        /* the old helper cleared its watch only when it finally resolved */
      },
    };
    const pending = legacyPickup(geo).then(() => {
      shown = true;
    });
    mock.timers.tick(200);
    await Promise.resolve();
    assert.equal(shown, false);
    mock.timers.tick(6_799);
    await Promise.resolve();
    assert.equal(shown, false);
    mock.timers.tick(1);
    await pending;
    assert.equal(shown, true);
  } finally {
    mock.timers.reset();
  }
});

test("a coarse fix is the first location, then a precise fix refines it", async (t) => {
  const started = Date.now();
  let quick: PositionOptions | undefined;
  const refined: number[] = [];
  const geo: Geo = {
    getCurrentPosition(success, _error, options) {
      quick = options;
      setTimeout(() => success(fake(23.78, 90.41, 800)), 40);
    },
    watchPosition(success) {
      setTimeout(() => success(fake(23.7802, 90.4102, 18)), 220);
      return 4;
    },
    clearWatch() {
      /* stopped after the precise fix */
    },
  };
  const pos = await requestRiderLocation({
    geo,
    storage: memory(),
    onRefine: (next) => refined.push(next.coords.accuracy),
  });
  const elapsed = Date.now() - started;
  assert.equal(quick?.enableHighAccuracy, false);
  assert.equal(quick?.maximumAge, 60_000);
  assert.ok((quick?.timeout ?? 0) <= 4_000);
  assert.equal(pos.coords.accuracy, 800);
  t.diagnostic(`time-to-first-location ${elapsed}ms; the previous helper held this same coarse fix until 7000ms`);
  assert.ok(elapsed < 300, `time-to-first-location ${elapsed}ms (old path held this fix until 7000ms)`);
  await new Promise((resolve) => setTimeout(resolve, 280));
  assert.deepEqual(refined, [18]);
});

test("a stored fix is shown before the phone answers", async (t) => {
  const storage = memory();
  storage.setItem("sherides-last-fix", JSON.stringify({ lat: 23.75, lng: 90.39, accuracy: 50, at: Date.now() }));
  const started = Date.now();
  const geo: Geo = {
    getCurrentPosition() {
      /* still asked, but must not block the stored pin */
    },
    watchPosition() {
      return 2;
    },
    clearWatch() {},
  };
  const pos = await requestRiderLocation({ geo, storage });
  const elapsed = Date.now() - started;
  assert.equal(pos.coords.latitude, 23.75);
  t.diagnostic(`stored time-to-first-location ${elapsed}ms`);
  assert.ok(elapsed < 30, `stored time-to-first-location ${elapsed}ms`);
});

test("permission denial rejects immediately and the Bangla fallback tells her to pick on the map", async () => {
  const started = Date.now();
  const geo: Geo = {
    getCurrentPosition(_success, error) {
      error?.({ code: 1, message: "denied" } as GeolocationPositionError);
    },
    watchPosition(_success, error) {
      error?.({ code: 1, message: "denied" } as GeolocationPositionError);
      return 3;
    },
    clearWatch() {},
  };
  await assert.rejects(() => requestRiderLocation({ geo, storage: memory() }), (error) => isLocationPermissionDenied(error));
  assert.ok(Date.now() - started < 200);
  assert.match(pickupLocationFallback({ code: 1 }), /লোকেশন বন্ধ আছে/);
  assert.match(pickupLocationFallback({ code: 1 }), /ম্যাপে বেছে নিন/);
  assert.match(pickupLocationFallback({ code: 3 }), /সময় লাগছে/);
});

test("address lookup is debounced, capped, and does not block on a hung geocoder", async () => {
  const calls: AbortSignal[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal;
    calls.push(signal);
    return new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  }) as typeof fetch;
  try {
    const started = Date.now();
    const first = reversePlace(23.7, 90.4, 30);
    const second = reversePlace(23.7001, 90.4001, 30);
    const [label] = await Promise.all([first, second]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.aborted, true);
    assert.match(label, /আপনার অবস্থান/);
    assert.ok(Date.now() - started < 800, `reverse lookup returned in ${Date.now() - started}ms`);
  } finally {
    globalThis.fetch = original;
  }
});

test("permission denied copy asks the user to tap Allow, not only the lock icon", () => {
  const message = locationErrorMessage({ code: 1 });
  assert.match(message, /Tap Allow/);
  assert.doesNotMatch(message, /lock icon/i);
  assert.equal(isLocationPermissionDenied({ code: 1 }), true);
  assert.equal(isLocationPermissionDenied({ code: 2 }), false);
});
