import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gatePushTargets, pushGateMode } from "./push-gate";
import { nearbyWindowHours, rideAlertText, ridePushContentV2 } from "./nearby-push";

const rows = [
  { user_id: "u1", endpoint: "https://push.example/one" },
  { user_id: "u2", endpoint: "https://push.example/two" },
];

test("preview and local never send to real subscribers; production sends to all", () => {
  assert.equal(pushGateMode({}), "dry-run");
  assert.equal(pushGateMode({ VERCEL_ENV: "preview" }), "dry-run");
  assert.deepEqual(gatePushTargets(rows, { VERCEL_ENV: "preview" }).allowed, []);
  assert.equal(gatePushTargets(rows, { VERCEL_ENV: "preview" }).held, 2);
  const allow = gatePushTargets(rows, { VERCEL_ENV: "preview", PUSH_TEST_ALLOWLIST: " https://push.example/two " });
  assert.equal(allow.mode, "allowlist");
  assert.deepEqual(allow.allowed.map((r) => r.user_id), ["u2"]);
  assert.deepEqual(gatePushTargets(rows, { VERCEL_ENV: "development", PUSH_TEST_ALLOWLIST: "u1" }).allowed.map((r) => r.user_id), ["u1"]);
  assert.equal(gatePushTargets(rows, { VERCEL_ENV: "production" }).allowed.length, 2);
});

test("v2 alert text: title with fare, body with distance and pickup", () => {
  const text = rideAlertText({ rideId: "r1", pickup: "  Dhanmondi   27 ", fare: 1250, distanceKm: 2.36 });
  assert.equal(text.title, "নতুন রাইড · ৳1,250");
  assert.equal(text.body, "2.4 কিমি দূরে · Dhanmondi 27");
  assert.equal(rideAlertText({ rideId: "r1", pickup: "", fare: null, distanceKm: null }).body, "৮ কিমির মধ্যে");
  const push = ridePushContentV2({ rideId: "abc", pickup: "Mirpur 10", fare: 90, distanceKm: 0.84 });
  assert.equal(push.title, "নতুন রাইড · ৳90");
  assert.equal(push.body, "0.8 কিমি দূরে · Mirpur 10");
  assert.equal(push.url, "/?flow=partner&request=abc");
  assert.equal(push.tag, "ride-abc");
});

test("location window defaults to 6 hours and is clamped", () => {
  assert.equal(nearbyWindowHours({}), 6);
  assert.equal(nearbyWindowHours({ NEARBY_LOCATION_WINDOW_HOURS: "3" }), 3);
  assert.equal(nearbyWindowHours({ NEARBY_LOCATION_WINDOW_HOURS: "100" }), 24);
  assert.equal(nearbyWindowHours({ NEARBY_LOCATION_WINDOW_HOURS: "0" }), 1);
});

test("v2 migration is additive, read-only and service-role only", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261210120000_nearby_push_v2.sql", import.meta.url), "utf8");
  assert.match(sql, /nearby_partner_push_targets_v2/);
  assert.match(sql, /distance_km/);
  assert.match(sql, /is_online/);
  assert.match(sql, /p_window_hours integer default 6/);
  assert.match(sql, /<= 8/);
  assert.match(sql, /security invoker/);
  assert.match(sql, /to service_role/);
  assert.doesNotMatch(sql, /drop (table|function)/i);
  assert.doesNotMatch(sql, /\b(delete|update|insert)\b/i);
  assert.doesNotMatch(sql, /grant .+ to (anon|authenticated)/i);
});

test("every push sender goes through the preview gate", () => {
  const send = readFileSync(new URL("./server/nearby-push.ts", import.meta.url), "utf8");
  const staff = readFileSync(new URL("./server/admin-push.ts", import.meta.url), "utf8");
  assert.match(send, /gatePushTargets/);
  assert.match(staff, /gatePushTargets/);
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /pushsubscriptionchange/);
  assert.match(sw, /requireInteraction/);
  assert.match(sw, /vibrate/);
  assert.match(sw, /গ্রহণ করুন/);
});
