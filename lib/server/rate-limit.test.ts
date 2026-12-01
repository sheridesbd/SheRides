import assert from "node:assert/strict";
import test from "node:test";
import { tooManyAttempts } from "./rate-limit";

test("allows attempts up to the limit, then blocks", () => {
  const key = `t-${Math.random()}`;
  for (let i = 0; i < 3; i += 1) assert.equal(tooManyAttempts(key, 3, 60_000), false);
  assert.equal(tooManyAttempts(key, 3, 60_000), true);
});

test("keys are independent", () => {
  const a = `a-${Math.random()}`;
  for (let i = 0; i < 5; i += 1) tooManyAttempts(a, 2, 60_000);
  assert.equal(tooManyAttempts(`b-${Math.random()}`, 2, 60_000), false);
});
