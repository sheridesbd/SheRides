"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { KIND_LABEL, RIDE_STATUS_LABEL, formatTaka, formatWhen, goErrorMessage, type GoRide } from "@/lib/go";
import { createClient } from "@/lib/supabase/client";

const ACTIVE = new Set(["requested", "accepted", "in_progress"]);

function RideRow({ ride, flow }: { ride: GoRide; flow: "ride" | "partner" }) {
  return (
    <Link href={`/?flow=${flow}&trip=${ride.id}`} className="card-surface flex items-center gap-3 p-4">
      <span className="min-w-0 flex-1">
        <span className="block font-bold">
          {RIDE_STATUS_LABEL[ride.status]} · {formatTaka(ride.fare)}
        </span>
        <span className="block text-sm text-secondary">
          {KIND_LABEL[ride.kind]} · {formatWhen(ride.scheduled_at ?? ride.created_at)}
        </span>
        <span className="block truncate text-sm">
          {ride.pickup_text}
          {ride.drop_text ? ` → ${ride.drop_text}` : ""}
        </span>
      </span>
      <Icon name="chevron_right" />
    </Link>
  );
}

/** Passenger: upcoming and past bookings. Rider: completed rides (upcoming ones are shown above in Rider mode). */
export function MyRides({ role }: { role: "passenger" | "rider" }) {
  const { user } = useAuth();
  const [rides, setRides] = useState<GoRide[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    if (!user) return;
    if (!supabase) return setError("Ride booking is not connected yet.");
    let query = supabase
      .from("go_rides")
      .select("*")
      .eq(role === "rider" ? "rider_id" : "passenger_id", user.id);
    if (role === "rider") query = query.eq("status", "completed");
    const { data, error: loadError } = await query.order("created_at", { ascending: false }).limit(50);
    if (loadError) return setError(goErrorMessage(loadError));
    setError(null);
    setRides((data ?? []) as GoRide[]);
  }, [role, user]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(poll);
  }, [load]);

  if (error) {
    return (
      <div className="card-surface p-4 text-sm text-error" role="alert">
        {error}{" "}
        <button type="button" className="font-bold underline" onClick={() => void load()}>Try again</button>
      </div>
    );
  }
  if (!rides) return <div className="skeleton h-24" />;

  if (role === "rider") {
    return rides.length ? (
      <div className="flex flex-col gap-3">{rides.map((ride) => <RideRow key={ride.id} ride={ride} flow="partner" />)}</div>
    ) : (
      <p className="card-surface p-4 text-sm text-secondary">No completed rides yet.</p>
    );
  }

  const upcoming = rides
    .filter((ride) => ACTIVE.has(ride.status))
    .sort((a, b) => (a.scheduled_at ?? a.created_at).localeCompare(b.scheduled_at ?? b.created_at));
  const past = rides.filter((ride) => !ACTIVE.has(ride.status));

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Upcoming</h2>
        {upcoming.length ? (
          upcoming.map((ride) => <RideRow key={ride.id} ride={ride} flow="ride" />)
        ) : (
          <p className="card-surface p-4 text-sm text-secondary">
            No upcoming bookings. <Link className="font-bold underline" href="/?flow=ride">Book a ride</Link>
          </p>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Trip history</h2>
        {past.length ? (
          past.map((ride) => <RideRow key={ride.id} ride={ride} flow="ride" />)
        ) : (
          <p className="card-surface p-4 text-sm text-secondary">Completed and cancelled trips will appear here.</p>
        )}
      </section>
    </div>
  );
}
