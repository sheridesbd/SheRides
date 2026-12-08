import assert from "node:assert/strict";
import { test } from "node:test";
import { localBdPhone, memberPhoneError, normalizeBdPhone } from "./phone";

test("Bangladesh numbers in local, country, and plus form become 8801XXXXXXXXX", () => {
  assert.equal(normalizeBdPhone("01712345678"), "8801712345678");
  assert.equal(normalizeBdPhone("01712 345 678"), "8801712345678");
  assert.equal(normalizeBdPhone("01712-345678"), "8801712345678");
  assert.equal(normalizeBdPhone("+8801712345678"), "8801712345678");
  assert.equal(normalizeBdPhone("8801712345678"), "8801712345678");
  assert.equal(normalizeBdPhone("+880 1712-345678"), "8801712345678");
});

test("a short or non-Bangladesh number is rejected", () => {
  assert.equal(normalizeBdPhone("0171234567"), null);
  assert.equal(normalizeBdPhone("02123456789"), null);
  assert.equal(normalizeBdPhone(""), null);
  assert.equal(memberPhoneError(""), "মোবাইল নম্বর দিন। / Enter your mobile number.");
  assert.match(memberPhoneError("123") ?? "", /01XXXXXXXXX/);
  assert.equal(memberPhoneError("+8801712345678"), null);
});

test("the form shows the local 01XXXXXXXXX shape", () => {
  assert.equal(localBdPhone("8801712345678"), "01712345678");
  assert.equal(localBdPhone("01712345678"), "01712345678");
});
