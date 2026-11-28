import type { GoRideKind, GoRideStatus } from "./go";

/** Mirrors the trigger in supabase/migrations/20261129090000_scheduled_pilot_booking_rules.sql. */
export const MIN_NOTICE_HOURS = 2;
export const MAX_AHEAD_DAYS = 30;
/** The captain's position is shared from this long before a pre-booked pickup. */
export const LOCATION_LEAD_MINUTES = 60;
/** Riders can accept a pre-booking this long after it is requested; then the admin assigns. */
export const ACCEPT_WINDOW_MINUTES = 30;
/** A rider with another ride this close to the pickup time is not available. */
export const RIDER_BUSY_MINUTES = 60;

const HOUR = 60 * 60 * 1000;
/** Bangladesh is UTC+6 all year (no daylight saving). */
const DHAKA_OFFSET = 6 * HOUR;

/** "YYYY-MM-DDTHH:mm" typed into the booking form is always Bangladesh time. */
export function dhakaInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+06:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toDhakaInput(date: Date): string {
  return new Date(date.getTime() + DHAKA_OFFSET).toISOString().slice(0, 16);
}

/** First time the form offers: notice period plus a few minutes to finish booking, on a 5-minute mark. */
export function earliestPickupInput(now = new Date()): string {
  const step = 5 * 60 * 1000;
  return toDhakaInput(new Date(Math.ceil((now.getTime() + MIN_NOTICE_HOURS * HOUR + step) / step) * step));
}

export function latestPickupInput(now = new Date()): string {
  return toDhakaInput(new Date(now.getTime() + MAX_AHEAD_DAYS * 24 * HOUR));
}

export function pickupTimeError(value: string, now = new Date()): string | null {
  const iso = dhakaInputToIso(value);
  if (!iso) return "Choose a pickup date and time.";
  const at = new Date(iso).getTime();
  if (at < now.getTime() + MIN_NOTICE_HOURS * HOUR) {
    return `Choose a time at least ${MIN_NOTICE_HOURS} hours from now (Bangladesh time).`;
  }
  if (at > now.getTime() + MAX_AHEAD_DAYS * 24 * HOUR) return `Choose a time within ${MAX_AHEAD_DAYS} days.`;
  return null;
}

type RideTiming = { kind: GoRideKind; status: GoRideStatus; scheduled_at: string | null };

export function pickupPassed(ride: RideTiming, now = new Date()): boolean {
  return ride.kind === "scheduled" && Boolean(ride.scheduled_at) && new Date(ride.scheduled_at!).getTime() <= now.getTime();
}

export function sharesLocation(ride: RideTiming, now = new Date()): boolean {
  if (ride.status === "in_progress") return true;
  if (ride.status !== "accepted") return false;
  if (ride.kind !== "scheduled" || !ride.scheduled_at) return true;
  return new Date(ride.scheduled_at).getTime() - now.getTime() <= LOCATION_LEAD_MINUTES * 60 * 1000;
}

type Requested = RideTiming & { created_at: string };

export function acceptMinutesLeft(ride: Requested, now = new Date()): number {
  const left = new Date(ride.created_at).getTime() + ACCEPT_WINDOW_MINUTES * 60 * 1000 - now.getTime();
  return Math.max(0, Math.ceil(left / 60000));
}

/** Unassigned pre-booking that riders may still accept themselves. */
export function openToRiders(ride: Requested, now = new Date()): boolean {
  return ride.kind === "scheduled" && ride.status === "requested" && !pickupPassed(ride, now) && acceptMinutesLeft(ride, now) > 0;
}

type Assigned = { id: string; rider_id: string | null; status: GoRideStatus; scheduled_at: string | null; accepted_at?: string | null; created_at: string };

/** Mirrors public.go_pilot_accept_window: riders who already have a ride around the pickup time. */
export function busyRiderIds(rides: Assigned[], pickupAt: string | null): Set<string> {
  const busy = new Set<string>();
  if (!pickupAt) return busy;
  for (const ride of rides) {
    if (!ride.rider_id) continue;
    const near = Math.abs(new Date(ride.scheduled_at ?? ride.accepted_at ?? ride.created_at).getTime() - new Date(pickupAt).getTime()) < RIDER_BUSY_MINUTES * 60 * 1000;
    if (ride.status === "in_progress" || (ride.status === "accepted" && near)) busy.add(ride.rider_id);
  }
  return busy;
}

export type RideEvent = { actor_role: "passenger" | "rider" | "staff"; event: "cancelled" | "rider_released"; reason: string | null; created_at: string };

const ACTOR = { passenger: "the passenger", rider: "the rider", staff: "SheRides staff" } as const;

export function rideEventText(event: Pick<RideEvent, "actor_role" | "event">): string {
  return event.event === "rider_released" ? "The rider released this booking" : `Cancelled by ${ACTOR[event.actor_role]}`;
}

/** One plain sentence under the status heading. */
export function rideStatusNote(ride: RideTiming & { created_at?: string }, now = new Date()): string {
  if (ride.status === "requested") {
    if (pickupPassed(ride, now)) return "No rider accepted before the pickup time. Cancel and book a new time, or contact support.";
    if (ride.kind === "scheduled" && ride.created_at && !openToRiders({ ...ride, created_at: ride.created_at }, now)) {
      return "SheRides is assigning a rider. You will get a notification.";
    }
    return "Not confirmed yet. You will get a notification when a rider is assigned.";
  }
  if (ride.status === "accepted") return "A rider is assigned to this booking.";
  if (ride.status === "in_progress") return "The ride has started.";
  if (ride.status === "completed") return "This ride is complete.";
  return "This booking was cancelled.";
}
