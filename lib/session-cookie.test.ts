import assert from "node:assert/strict";
import { test } from "node:test";
import { persistentCookie, SESSION_MAX_AGE_SECONDS } from "./session-cookie";

test("a new session cookie lasts hundreds of days and is not a tab cookie", () => {
  const cookie = persistentCookie("token", { maxAge: 3600, expires: new Date(), httpOnly: false, path: "/tmp" });
  assert.equal(cookie.maxAge, SESSION_MAX_AGE_SECONDS);
  assert.equal(cookie.path, "/");
  assert.equal(cookie.sameSite, "lax");
  assert.equal("expires" in cookie, false);
  assert.ok(SESSION_MAX_AGE_SECONDS >= 60 * 60 * 24 * 365);
});

test("signing out still clears the cookie", () => {
  assert.equal(persistentCookie("", { maxAge: 3600 }).maxAge, 0);
  assert.equal(persistentCookie("token", { maxAge: 0 }).maxAge, 0);
});
