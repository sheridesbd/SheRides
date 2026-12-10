import assert from "node:assert/strict";
import test from "node:test";
import { markSeen, pickNearbyPending, readSeen, unseen, type PendingRide } from "./ride-catchup";
import { offsetNorth } from "./nearby-push";

const DHAKA = { lat: 23.7465, lng: 90.3760 };
const NOW = Date.parse("2026-12-10T06:00:00Z");

function ride(id: string, km: number, extra: Partial<PendingRide> = {}): PendingRide {
  const spot = offsetNorth(DHAKA, km);
  return {
    id, kind: "now", status: "requested", rider_id: null, passenger_id: "p-" + id,
    pickup_text: "Pickup " + id, pickup_lat: spot.lat, pickup_lng: spot.lng, fare: 120,
    created_at: new Date(NOW - 5 * 60 * 1000).toISOString(), ...extra,
  };
}

test("catch-up keeps open nearby rides, nearest first, and skips hire, taken, own, old and far ones", () => {
  const list = [
    ride("far", 9),
    ride("near", 2),
    ride("nearer", 0.5),
    ride("hire", 1, { kind: "hire" }),
    ride("taken", 1, { rider_id: "r1" }),
    ride("mine", 1, { passenger_id: "me" }),
    ride("old", 1, { created_at: new Date(NOW - 45 * 60 * 1000).toISOString() }),
    ride("done", 1, { status: "accepted" }),
  ];
  const out = pickNearbyPending(list, DHAKA, "me", NOW);
  assert.deepEqual(out.map((r) => r.id), ["nearer", "near"]);
  assert.ok(Math.abs(out[1].distanceKm - 2) < 0.05);
});

test("seen ids dedupe alerts and expire after a day", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  markSeen(storage, ["a"], NOW);
  assert.deepEqual(unseen([{ id: "a" }, { id: "b" }], readSeen(storage, NOW)).map((r) => r.id), ["b"]);
  assert.deepEqual(unseen([{ id: "a" }], readSeen(storage, NOW + 25 * 60 * 60 * 1000)).map((r) => r.id), ["a"]);
});
