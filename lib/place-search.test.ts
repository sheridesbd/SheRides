import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { geocodeAddress } from "./go";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

test("a typed destination geocodes to the top match", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const href = String(url);
    if (href.includes("photon.komoot.io")) {
      return jsonResponse({
        features: [{
          geometry: { coordinates: [90.412, 23.792] },
          properties: { name: "Gulshan 2", city: "Dhaka", countrycode: "BD" },
        }],
      });
    }
    return jsonResponse([]);
  }) as typeof fetch;
  try {
    const place = await geocodeAddress("Gulshan 2", { lat: 23.75, lng: 90.37 });
    assert.equal(place?.label, "Gulshan 2, Dhaka");
    assert.ok(place && Math.abs(place.lat - 23.792) < 0.001);
    assert.ok(place && Math.abs(place.lng - 90.412) < 0.001);
  } finally {
    globalThis.fetch = original;
  }
});

test("a hung suggestion server falls back and still returns an address", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const href = String(url);
    if (href.includes("photon.komoot.io")) return new Promise(() => undefined);
    if (href.includes("nominatim.openstreetmap.org")) {
      return jsonResponse([{ display_name: "Banani 11, Dhaka, Bangladesh", lat: "23.793", lon: "90.406" }]);
    }
    return jsonResponse([]);
  }) as typeof fetch;
  try {
    const started = Date.now();
    const place = await geocodeAddress("Banani 11");
    assert.ok(Date.now() - started < 3500, `geocode took ${Date.now() - started}ms`);
    assert.match(place?.label ?? "", /Banani 11/);
    assert.equal(place?.lat, 23.793);
  } finally {
    globalThis.fetch = original;
  }
});

test("booking no longer blocks on the English suggestion message, and the password card left the ride form", () => {
  const book = readFileSync(new URL("../components/go/BookRide.tsx", import.meta.url), "utf8");
  const hub = readFileSync(new URL("../components/go/GoHub.tsx", import.meta.url), "utf8");
  const profile = readFileSync(new URL("../components/profile/ProfileView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(book, /Choose where you are going from the suggestions/);
  assert.match(book, /কোথায় যাবেন\?/);
  assert.match(book, /geocodeAddress/);
  assert.match(book, /\/api\/go\/nearby-notify/);
  assert.doesNotMatch(hub, /below=\{<div className="mt-6"><PasswordCard \/><\/div>\}/);
  // Password, mobile number and profile photo live together in the profile's Account settings.
  const settings = readFileSync(new URL("../components/profile/AccountSettings.tsx", import.meta.url), "utf8");
  assert.match(profile, /<AccountSettings \/>/);
  assert.match(settings, /<PasswordCard \/>/);
  assert.doesNotMatch(hub, /PasswordCard/);
});
