import assert from "node:assert/strict";
import test from "node:test";
import { acceptMinutesLeft, busyRiderIds, openToRiders, dhakaInputToIso, earliestPickupInput, pickupTimeError, rideStatusNote, sharesLocation, toDhakaInput } from "./booking-rules";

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

test("riders have 30 minutes to accept", () => {
  const ride = { kind: "scheduled" as const, status: "requested" as const, scheduled_at: "2026-11-29T15:00:00Z", created_at: "2026-11-29T09:45:00Z" };
  assert.equal(acceptMinutesLeft(ride, now), 15);
  assert.equal(openToRiders(ride, now), true);
  assert.equal(openToRiders(ride, new Date("2026-11-29T10:15:00Z")), false);
  assert.match(rideStatusNote(ride, new Date("2026-11-29T10:20:00Z")), /assigning a rider/);
});

test("a rider with a ride near the pickup time is not available", () => {
  const taken = { id: "a", rider_id: "r1", status: "accepted" as const, scheduled_at: "2026-11-29T15:30:00Z", created_at: "2026-11-29T09:00:00Z" };
  assert.deepEqual([...busyRiderIds([taken], "2026-11-29T15:00:00Z")], ["r1"]);
  assert.equal(busyRiderIds([taken], "2026-11-29T18:00:00Z").size, 0);
});
