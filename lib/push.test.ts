import assert from "node:assert/strict";
import test from "node:test";
import { pushSupport } from "./push";

const full = { hasServiceWorker: true, hasPushManager: true, hasNotification: true, ios: false, standalone: false };

test("push support follows browser features", () => {
  assert.equal(pushSupport(full), "ok");
  assert.equal(pushSupport({ ...full, hasPushManager: false }), "unsupported");
  assert.equal(pushSupport({ ...full, hasNotification: false }), "unsupported");
});

test("iPhone needs the Home Screen app first", () => {
  assert.equal(pushSupport({ ...full, ios: true, hasPushManager: false }), "ios-needs-home-screen");
  assert.equal(pushSupport({ ...full, ios: true, standalone: true }), "ok");
});
