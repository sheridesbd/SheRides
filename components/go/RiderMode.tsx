"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BkashNumberCard } from "@/components/go/BkashNumberCard";
import { EarningsPanel } from "@/components/go/EarningsPanel";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { useMyPosition } from "@/hooks/useMyPosition";
import { locationErrorMessage, requestRiderLocation } from "@/lib/geolocation";
import {
  KIND_LABEL,
  RIDE_STATUS_LABEL,
  formatTaka,
  formatWhen,
  goErrorMessage,
  roadKm,
  type GoRide,
} from "@/lib/go";
import { createClient } from "@/lib/supabase/client";

type RideWithPassenger = GoRide & { passenger: { full_name: string; avatar_url: string | null } | null };
const SELECT = "*, passenger:profiles!go_rides_passenger_id_fkey(full_name, avatar_url)";

export function RiderMode() {
  const router = useRouter();
  const { user } = useAuth();
  const focusId = useSearchParams().get("request");
  const [online, setOnline] = useState(false);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [open, setOpen] = useState<RideWithPassenger[]>([]);
  const [mine, setMine] = useState<RideWithPassenger[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const heartbeat = useRef<number | null>(null);
  const latest = useRef<{ lat: number; lng: number } | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    if (!user) return;
    if (!supabase) {
      setBoardError("Rider mode is not connected yet.");
      return;
    }
    const [openResult, mineResult, stateResult] = await Promise.all([
      supabase.from("go_rides").select(SELECT).eq("status", "requested").is("rider_id", null).neq("kind", "hire").order("created_at", { ascending: false }).limit(30),
      supabase.from("go_rides").select(SELECT).eq("rider_id", user.id).in("status", ["accepted", "in_progress"]).order("scheduled_at", { ascending: true, nullsFirst: true }),
      supabase.from("go_rider_state").select("is_online").eq("user_id", user.id).maybeSingle(),
    ]);
    const failed = openResult.error || mineResult.error || stateResult.error;
    if (failed) {
      setBoardError(goErrorMessage(failed));
      return;
    }
    setBoardError(null);
    setOpen(((openResult.data ?? []) as RideWithPassenger[]).filter((r) => r.passenger_id !== user.id));
    setMine((mineResult.data ?? []) as RideWithPassenger[]);
    if (stateResult.data) setOnline(Boolean(stateResult.data.is_online));
  }, [user]);

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(`ride-request-${focusId}`)?.scrollIntoView({ block: "center" });
  }, [focusId, open]);

  useEffect(() => {
    void load();
    const supabase = createClient();
    if (!supabase) return;
    const channel = supabase
      .channel(`go-rider-board:${Math.random().toString(36).slice(2, 10)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "go_rides" }, () => void load())
      .subscribe();
    const poll = window.setInterval(() => void load(), 20000);
    return () => {
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [load]);

  // Live GPS is followed continuously while she is online or on a ride; each beat sends the newest fix.
  const sendBeat = useCallback(async (isOnline: boolean) => {
    const supabase = createClient();
    if (!supabase) return;
    let lat: number | null = null;
    let lng: number | null = null;
    try {
      const live = latest.current;
      if (live) {
        lat = live.lat;
        lng = live.lng;
      } else {
        const pos = await requestRiderLocation();
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      }
      setMe({ lat, lng });
    } catch (err) {
      if (isOnline) setMessage(locationErrorMessage(err));
    }
    const { error } = await supabase.rpc("go_set_online", { p_online: isOnline, p_lat: lat, p_lng: lng });
    if (error) setMessage(goErrorMessage(error));
  }, []);

  const tracking = useMyPosition(online || mine.length > 0);
  useEffect(() => {
    latest.current = tracking ? { lat: tracking.lat, lng: tracking.lng } : null;
  }, [tracking]);

  // While online (or on an active ride) send location every 10 seconds so passengers can track.
  useEffect(() => {
    const active = online || mine.length > 0;
    if (!active) return;
    void sendBeat(online);
    heartbeat.current = window.setInterval(() => void sendBeat(online), 10000);
    return () => {
      if (heartbeat.current) window.clearInterval(heartbeat.current);
    };
  }, [online, mine.length, sendBeat]);

  async function toggle() {
    setMessage(null);
    const next = !online;
    setOnline(next);
    await sendBeat(next);
    // Ride catch-up: show nearby requests that are already waiting.
    if (next) window.dispatchEvent(new Event("sherides-rider-online"));
  }

  async function accept(ride: GoRide) {
    const supabase = createClient();
    if (!supabase) return;
    setBusyId(ride.id);
    setMessage(null);
    const { error } = await supabase.rpc("go_accept_ride", { p_ride_id: ride.id });
    setBusyId(null);
    if (error) {
      setMessage(goErrorMessage(error));
      void load();
      return;
    }
    router.push(`/?flow=partner&trip=${ride.id}`);
  }

  return (
    <div className="flex flex-col gap-3">
      <BkashNumberCard />
      <div className="card-surface p-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-pressed={online}
          aria-label={online ? "Go offline" : "Go online"}
          className={`relative w-20 h-11 rounded-full transition-colors shrink-0 ${online ? "bg-green-600" : "bg-surface-container-high"}`}
        >
          <span className={`absolute top-1 w-9 h-9 rounded-full bg-white shadow transition-all ${online ? "left-10" : "left-1"}`} />
        </button>
        <div>
          <p className="font-headline-md text-[20px] font-bold">{online ? "You are online" : "You are offline"}</p>
          <p className="font-body-sm text-secondary">
            {online ? "Keep this page open to receive ride-now requests near you." : "Go online to receive ride-now requests. Pre-bookings show below anytime."}
          </p>
        </div>
      </div>
      {message && <p className="font-body-sm text-error" role="alert">{message}</p>}
      <EarningsPanel />

      {mine.length > 0 && (
        <section>
          <h3 className="font-headline-md text-[18px] font-bold mb-3">Your active rides</h3>
          <div className="flex flex-col gap-3">
            {mine.map((ride) => (
              <Link key={ride.id} href={`/?flow=partner&trip=${ride.id}`} className="card-surface card-hover p-4 flex items-center gap-3">
                <Icon name="two_wheeler" className="text-accent-magenta" />
                <div className="flex-1 min-w-0">
                  <p className="font-label-lg truncate">{ride.passenger?.full_name ?? "Passenger"} · {RIDE_STATUS_LABEL[ride.status]}</p>
                  <p className="font-body-sm text-tertiary truncate">{ride.pickup_text}</p>
                </div>
                <Icon name="chevron_right" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 className="font-headline-md text-[18px] font-bold mb-3">Pre-booked ahead</h3>
        {open.filter((ride) => ride.kind === "scheduled").length === 0 ? (
          <p className="card-surface mb-4 p-4 text-sm text-secondary">No scheduled rides waiting.</p>
        ) : (
          <div className="mb-6 flex flex-col gap-3">
            {open.filter((ride) => ride.kind === "scheduled").map((ride) => (
              <article key={ride.id} id={`ride-request-${ride.id}`} className={`card-surface flex flex-col gap-2 border p-4 ${focusId === ride.id ? "border-[#7044f5] ring-2 ring-[#7044f5]" : "border-[#FFB804]/30"}`}>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#FFB804]">{formatWhen(ride.scheduled_at)}</p>
                <p className="font-label-lg">{ride.passenger?.full_name ?? "Passenger"} · {formatTaka(ride.fare)}</p>
                <p className="text-sm text-white/70">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</p>
                <button type="button" disabled={busyId === ride.id} onClick={() => void accept(ride)} className="btn btn-primary h-11 min-h-11 text-sm">
                  {busyId === ride.id ? "Accepting…" : "Accept pre-book"}
                </button>
              </article>
            ))}
          </div>
        )}
        <h3 className="font-headline-md text-[18px] font-bold mb-3">Open requests now</h3>
        {boardError ? (
          <p className="card-surface p-4 font-body-sm text-error text-center" role="alert">{boardError}</p>
        ) : open.filter((ride) => ride.kind !== "scheduled").length === 0 ? (
          <p className="card-surface p-4 font-body-sm text-secondary text-center">No open requests right now.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {open.filter((ride) => ride.kind !== "scheduled").map((ride) => {
              const away = me && ride.pickup_lat != null && ride.pickup_lng != null ? roadKm(me, { lat: ride.pickup_lat, lng: ride.pickup_lng }) : null;
              return (
                <article key={ride.id} id={`ride-request-${ride.id}`} className={`card-surface p-3 flex flex-col gap-3 ${focusId === ride.id ? "ring-2 ring-[#7044f5]" : ""}`}>
                  <div className="flex items-center gap-3">
                    <span className="avatar-ring w-11 h-11 rounded-full overflow-hidden shrink-0">
                      <Avatar src={ride.passenger?.avatar_url} alt={ride.passenger?.full_name ?? "Passenger"} size={44} className="w-full h-full" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="font-label-lg truncate">{ride.passenger?.full_name ?? "Passenger"}</p>
                      <p className="font-body-sm text-tertiary">
                        {KIND_LABEL[ride.kind]} · {ride.kind === "now" ? "Now" : formatWhen(ride.scheduled_at)}
                        {ride.kind === "hire" && ride.hire_hours ? ` · ${ride.hire_hours} h` : ""}
                      </p>
                    </div>
                    <p className="font-headline-md text-[20px] font-bold text-accent-magenta">{formatTaka(ride.fare)}</p>
                  </div>
                  <div className="font-body-sm flex flex-col gap-1">
                    <p className="flex gap-2"><Icon name="trip_origin" size={18} className="text-green-600" />{ride.pickup_text}{away != null ? ` · ${away.toFixed(1)} km from you` : ""}</p>
                    {ride.drop_text && <p className="flex gap-2"><Icon name="flag" size={18} className="text-accent-magenta" />{ride.drop_text}{ride.distance_km ? ` · ${Number(ride.distance_km).toFixed(1)} km trip` : ""}</p>}
                    {ride.note && <p className="text-secondary italic">“{ride.note}”</p>}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === ride.id}
                    onClick={() => void accept(ride)}
                    className="btn btn-primary w-full"
                  >
                    {busyId === ride.id ? "Accepting…" : "Accept ride"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
