"use client";

import type { ReactNode } from "react";
import type { AdminGoApplication, AdminGoRide, AdminRideEvent } from "@/components/admin/GoAdminBoard";
import { rideEventText } from "@/lib/booking-rules";
import { RIDE_STATUS_LABEL, formatTaka, formatWhen } from "@/lib/go";

function route(ride: AdminGoRide) {
  return `${ride.pickup_text}${ride.drop_text ? ` → ${ride.drop_text}` : ""}`;
}

/** Upcoming bookings, unassigned bookings (passed in), cancellations and commission records. */
export function BookingSections({
  rides,
  events,
  eventsMissing,
  riders,
  children,
}: {
  rides: AdminGoRide[];
  events: AdminRideEvent[];
  eventsMissing: boolean;
  riders: AdminGoApplication[];
  children: ReactNode;
}) {
  const upcoming = rides
    .filter((ride) => ride.scheduled_at && (ride.status === "requested" || ride.status === "accepted"))
    .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!));
  const byId = new Map(rides.map((ride) => [ride.id, ride]));
  // Cancellations recorded before the event log existed still show, without a role.
  const logged = new Set(events.filter((e) => e.event === "cancelled").map((e) => e.ride_id));
  const older = rides.filter((ride) => ride.status === "cancelled" && !logged.has(ride.id));
  const money = riders
    .filter((app) => app.status === "approved" || app.status === "suspended")
    .map((app) => {
      const done = rides.filter((ride) => ride.rider_id === app.user_id && ride.status === "completed");
      return { id: app.user_id, name: app.full_name, trips: done.length, collected: done.reduce((sum, ride) => sum + ride.fare, 0) };
    });

  return (
    <>
      <section id="upcoming" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Upcoming bookings ({upcoming.length})</h2>
        {upcoming.length ? (
          upcoming.map((ride) => (
            <article key={ride.id} className="card-surface p-4">
              <p className="font-semibold">{formatWhen(ride.scheduled_at)} · {RIDE_STATUS_LABEL[ride.status]} · {formatTaka(ride.fare)}</p>
              <p className="text-sm text-secondary">{ride.passenger?.full_name ?? "Passenger"} → {ride.rider?.full_name ?? "No rider yet"}</p>
              <p className="text-sm text-secondary">{route(ride)}</p>
            </article>
          ))
        ) : (
          <p className="card-surface p-4 text-secondary">No pre-bookings coming up.</p>
        )}
      </section>

      {children}

      <section id="cancellations" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Cancellations</h2>
        {eventsMissing && (
          <p role="alert" className="card-surface p-4 text-sm text-error">
            Who-cancelled records are not available. Apply supabase/migrations/20261129090000_scheduled_pilot_booking_rules.sql.
          </p>
        )}
        {events.map((event) => {
          const ride = byId.get(event.ride_id);
          return (
            <article key={event.id} className="card-surface p-4">
              <p className="font-semibold">{rideEventText(event)} · {formatWhen(event.created_at)}</p>
              <p className="text-sm text-secondary">{ride ? route(ride) : `Booking #${event.ride_id.slice(0, 8)}`}</p>
              {event.reason && <p className="text-sm text-secondary">{event.reason}</p>}
            </article>
          );
        })}
        {older.slice(0, 20).map((ride) => (
          <article key={ride.id} className="card-surface p-4">
            <p className="font-semibold">Cancelled · {formatWhen(ride.cancelled_at)}</p>
            <p className="text-sm text-secondary">{route(ride)}</p>
            {ride.cancel_reason && <p className="text-sm text-secondary">{ride.cancel_reason}</p>}
          </article>
        ))}
        {!events.length && !older.length && <p className="card-surface p-4 text-secondary">No cancellations.</p>}
      </section>

      <section id="commission" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Commission records</h2>
        <p className="text-sm text-secondary">
          No commission rule is approved, so nothing is charged, no deposits are recorded and no rider is blocked. Fares cover the latest 300 rides.
        </p>
        {money.length ? (
          money.map((row) => (
            <article key={row.id} className="card-surface p-4">
              <p className="font-semibold">{row.name} · {row.trips} completed</p>
              <p className="text-sm text-secondary">
                Fare collected {formatTaka(row.collected)} · Commission due {formatTaka(0)} · Confirmed deposits {formatTaka(0)} · Outstanding {formatTaka(0)}
              </p>
            </article>
          ))
        ) : (
          <p className="card-surface p-4 text-secondary">No approved riders yet.</p>
        )}
      </section>
    </>
  );
}
