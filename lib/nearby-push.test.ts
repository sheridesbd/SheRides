import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  LOCATION_MAX_AGE_MS,
  haversineKm,
  offsetNorth,
  partnerRequestPath,
  readVapidConfig,
  ridePushContent,
  selectNearbyPartners,
  type PartnerFix,
} from "./nearby-push";

const DHAKA = { lat: 23.7806, lng: 90.4125 };
const NOW = Date.parse("2026-12-08T12:00:00Z");

function partner(partial: Partial<PartnerFix> & Pick<PartnerFix, "userId">): PartnerFix {
  return {
    lat: DHAKA.lat,
    lng: DHAKA.lng,
    updatedAt: NOW - 60_000,
    endpoint: `https://push.example/${partial.userId}`,
    ...partial,
  };
}

test("8 km circle keeps a partner 5 km away and drops one 12 km away", () => {
  const near = offsetNorth(DHAKA, 5);
  const far = offsetNorth(DHAKA, 12);
  assert.ok(haversineKm(near.lat, near.lng, DHAKA.lat, DHAKA.lng) < 8);
  assert.ok(haversineKm(far.lat, far.lng, DHAKA.lat, DHAKA.lng) > 8);
  assert.ok(Math.abs(haversineKm(near.lat, near.lng, DHAKA.lat, DHAKA.lng) - 5) < 0.05);

  const chosen = selectNearbyPartners(
    [
      partner({ userId: "near", ...near }),
      partner({ userId: "far", ...far }),
    ],
    DHAKA,
    "passenger",
    NOW,
  );
  assert.deepEqual(chosen.map((row) => row.userId), ["near"]);
});

test("exactly 8 km is inside the circle and just over 8 km is outside", () => {
  const edge = offsetNorth(DHAKA, 8);
  const over = offsetNorth(DHAKA, 8.05);
  const chosen = selectNearbyPartners(
    [
      partner({ userId: "edge", ...edge }),
      partner({ userId: "over", ...over }),
    ],
    DHAKA,
    "passenger",
    NOW,
  );
  assert.deepEqual(chosen.map((row) => row.userId), ["edge"]);
});

test("stale locations and the requester are excluded", () => {
  const fresh = partner({ userId: "fresh" });
  const stale = partner({ userId: "stale", updatedAt: NOW - LOCATION_MAX_AGE_MS - 1 });
  const self = partner({ userId: "passenger" });
  const chosen = selectNearbyPartners([fresh, stale, self], DHAKA, "passenger", NOW);
  assert.deepEqual(chosen.map((row) => row.userId), ["fresh"]);
});

test("notification copy is Bangla and opens the partner request", () => {
  const content = ridePushContent("Dhanmondi 27", "ride-1");
  assert.equal(content.title, "নতুন রাইড রিকোয়েস্ট");
  assert.match(content.body, /৮ কিমি/);
  assert.match(content.body, /Dhanmondi 27/);
  assert.equal(content.url, partnerRequestPath("ride-1"));
  assert.equal(partnerRequestPath("abc"), "/?flow=partner&request=abc");
});

test("VAPID config is absent unless public key, private key and subject are all set", () => {
  assert.equal(readVapidConfig({}), null);
  assert.equal(readVapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv" }), null);
  assert.equal(
    readVapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "hello@sherides.online" }),
    null,
  );
  assert.deepEqual(
    readVapidConfig({
      VAPID_PUBLIC_KEY: " pub ",
      VAPID_PRIVATE_KEY: "priv",
      VAPID_SUBJECT: "mailto:hello@sherides.online",
    }),
    { publicKey: "pub", privateKey: "priv", subject: "mailto:hello@sherides.online" },
  );
});

test("migration filters approved riders with haversine, 8 km and 30 minutes, and locks rows to the owner", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261208143000_nearby_ride_web_push.sql", import.meta.url), "utf8");
  assert.match(sql, /push_haversine_km/);
  assert.match(sql, /<= 8/);
  assert.match(sql, /interval '30 minutes'/);
  assert.match(sql, /a\.role = 'rider'/);
  assert.match(sql, /a\.status = 'approved'/);
  assert.match(sql, /l\.user_id <> p_exclude/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /\(select auth\.uid\(\)\) = user_id/);
  assert.match(sql, /grant select, insert, update, delete on table public\.push_subscriptions to authenticated/);
  assert.match(sql, /grant select, insert, update, delete on table public\.user_last_locations to authenticated/);
  assert.match(sql, /to service_role/);
  assert.doesNotMatch(sql, /create extension/i);
  assert.doesNotMatch(sql, /grant .+ to anon/i);
});

test("closed-app push stays urgent for 12 hours and drops dead subscriptions", () => {
  const send = readFileSync(new URL("../lib/server/nearby-push.ts", import.meta.url), "utf8");
  const staff = readFileSync(new URL("../lib/server/admin-push.ts", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  for (const source of [send, staff]) {
    assert.match(source, /TTL: 12 \* 60 \* 60/);
    assert.match(source, /urgency: "high"/);
    assert.match(source, /status === 410/);
  }
  assert.match(sw, /showNotification/);
  assert.match(sw, /silent: false/);
  assert.match(sw, /sherides-v4/);
});

test("service worker updates itself and does not cache api or auth", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.match(sw, /sherides-v/);
  assert.match(sw, /\/api/);
  assert.match(sw, /\/auth/);
  assert.match(sw, /networkFirst/);
  assert.match(sw, /push/);
  assert.match(sw, /notificationclick/);
  assert.match(sw, /নতুন রাইড রিকোয়েস্ট/);
  const register = readFileSync(new URL("../components/pwa/RegisterSW.tsx", import.meta.url), "utf8");
  assert.match(register, /নতুন update এসেছে/);
  assert.match(register, /SKIP_WAITING/);
  const profile = readFileSync(new URL("../components/profile/ProfileView.tsx", import.meta.url), "utf8");
  assert.match(profile, /EnableNotifications/);
  const enable = readFileSync(new URL("../components/pwa/EnableNotifications.tsx", import.meta.url), "utf8");
  assert.match(enable, /Notification চালু করুন/);
  const css = readFileSync(new URL("../components/public-app/public-app.css", import.meta.url), "utf8");
  assert.match(css, /\.public-action \{ justify-content: flex-start; min-height: 48px/);
  assert.match(css, /\.admin-link \{[\s\S]*min-height: 44px/);
  assert.match(css, /\.sr-segment-btn \{[\s\S]*min-height: 44px/);
});
