import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the completed ride screen keeps one rating submit and drops tax and audit copy", () => {
  const rating = readFileSync(new URL("../components/go/RideFollowup.tsx", import.meta.url), "utf8");
  const receipt = readFileSync(new URL("../components/go/RideReceipt.tsx", import.meta.url), "utf8");
  const details = readFileSync(new URL("../components/go/RideDetails.tsx", import.meta.url), "utf8");
  const locale = readFileSync(new URL("./locale.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(rating, /Sanctuary protocol audit/);
  assert.doesNotMatch(rating, /Tips are not collected/);
  assert.doesNotMatch(rating, /Submit Rating & Feedback/);
  assert.match(rating, /rate\.submit/);
  assert.doesNotMatch(receipt, /tax invoice/i);
  assert.doesNotMatch(receipt, /Print receipt/);
  assert.match(details, /ride\.status !== "completed"/);
  assert.match(locale, /How was your ride with \{name\}\?/);
  assert.match(locale, /\{name\}-এর সাথে রাইড কেমন ছিল\?/);
  assert.match(locale, /মন্তব্য \(ঐচ্ছিক\)/);
  assert.match(locale, /পেমেন্ট/);
});
