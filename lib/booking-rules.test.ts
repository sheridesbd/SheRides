import assert from "node:assert/strict";
import test from "node:test";
import { dhakaInputToIso, earliestPickupInput, pickupTimeError, rideStatusNote, sharesLocation, toDhakaInput } from "./booking-rules";

const now = new Date("2026-11-29T10:00:00Z"); // 16:00 in Dhaka

test("form times are read as Bangladesh time", () => {
  assert.equal(dhakaInputToIso("2026-11-29T18:00"), "2026-11-29T12:00:00.000Z");
  assert.equal(toDhakaInput(now), "2026-11-29T16:00");
  assert.equal(dhakaInputToIso("tomorrow"), null);
});

test("pre-bookings need two hours' notice", () => {
  assert.match(pickupTimeError("2026-11-29T17:59", now) ?? "", /at least 2 hours/);
  assert.equal(pickupTimeError("2026-11-29T18:00", now), null);
  assert.match(pickupTimeError("2027-01-15T18:00", now) ?? "", /within 30 days/);
  assert.equal(pickupTimeError(earliestPickupInput(now), now), null);
});

test("location is shared only near pickup or during the ride", () => {
  const ride = { kind: "scheduled" as const, status: "accepted" as const, scheduled_at: "2026-11-29T12:00:00Z" };
  assert.equal(sharesLocation(ride, now), false);
  assert.equal(sharesLocation(ride, new Date("2026-11-29T11:00:00Z")), true);
  assert.equal(sharesLocation({ ...ride, status: "completed" }, now), false);
});

test("an unaccepted booking past its time says so", () => {
  const ride = { kind: "scheduled" as const, status: "requested" as const, scheduled_at: "2026-11-29T09:00:00Z" };
  assert.match(rideStatusNote(ride, now), /No rider accepted/);
});
