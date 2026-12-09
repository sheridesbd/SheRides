import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { UPDATE_CHECK_MS, shouldOfferUpdate } from "./app-update";

test("a waiting worker offers Update, and a different live build does too", () => {
  assert.equal(shouldOfferUpdate({ buildId: "aaa", remoteId: "aaa", hasWaitingWorker: true }), true);
  assert.equal(shouldOfferUpdate({ buildId: "aaa", remoteId: "bbb", hasWaitingWorker: false }), true);
  assert.equal(shouldOfferUpdate({ buildId: "aaa", remoteId: "aaa", hasWaitingWorker: false }), false);
  assert.equal(shouldOfferUpdate({ buildId: "dev", remoteId: "bbb", hasWaitingWorker: false }), false);
  assert.equal(shouldOfferUpdate({ buildId: "aaa", remoteId: "dev", hasWaitingWorker: false }), false);
  assert.equal(shouldOfferUpdate({ buildId: "aaa", remoteId: null, hasWaitingWorker: false }), false);
});

test("the installed app asks for an update every few minutes and on a tap", () => {
  assert.ok(UPDATE_CHECK_MS >= 60_000 && UPDATE_CHECK_MS <= 5 * 60_000);
  const ui = readFileSync(new URL("../components/pwa/RegisterSW.tsx", import.meta.url), "utf8");
  assert.match(ui, /নতুন update এসেছে/);
  assert.match(ui, /"Update"/);
  assert.match(ui, /SKIP_WAITING/);
  assert.match(ui, /controllerchange/);
  assert.match(ui, /visibilitychange/);
  assert.match(ui, /UPDATE_CHECK_MS/);
  assert.match(ui, /\/api\/version/);
  assert.match(ui, /updateViaCache: "none"/);
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /SKIP_WAITING/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.match(sw, /showNotification/);
  const config = readFileSync(new URL("../next.config.mjs", import.meta.url), "utf8");
  assert.match(config, /\/sw\.js/);
  assert.match(config, /no-cache, no-store, must-revalidate/);
});
