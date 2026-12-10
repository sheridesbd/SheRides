"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { goErrorMessage } from "@/lib/go";
import { notificationPermission } from "@/lib/nearby-enable";
import { partnerRequestPath, rideAlertText } from "@/lib/nearby-push";
import { armNotificationSoundUnlock, playNotificationTung } from "@/lib/notification-sound";
import { CATCHUP_MAX_AGE_MS, markSeen, pickNearbyPending, readSeen, unseen, type NearbyPending, type PendingRide } from "@/lib/ride-catchup";
import { createClient } from "@/lib/supabase/client";

const POLL_MS = 30_000;
const RIDE_FIELDS = "id, kind, status, rider_id, passenger_id, pickup_text, pickup_lat, pickup_lng, fare, created_at";

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

async function geoGranted() {
  try {
    if (!navigator.permissions?.query) return "unknown" as const;
    return (await navigator.permissions.query({ name: "geolocation" as PermissionName })).state;
  } catch {
    return "unknown" as const;
  }
}

/** Current position without ever showing a new location prompt; falls back to her last saved fix. */
async function whereAmI(userId: string): Promise<{ lat: number; lng: number } | null> {
  if (navigator.geolocation && (await geoGranted()) === "granted") {
    const live = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: false, maximumAge: 120_000, timeout: 8_000 },
      );
    });
    if (live) return live;
  }
  const supabase = createClient();
  if (!supabase) return null;
  const [state, saved] = await Promise.all([
    supabase.from("go_rider_state").select("lat, lng, updated_at").eq("user_id", userId).maybeSingle(),
    supabase.from("user_last_locations").select("lat, lng, updated_at").eq("user_id", userId).maybeSingle(),
  ]);
  const spots = [state.data, saved.data].filter(
    (row): row is { lat: number; lng: number; updated_at: string } => Boolean(row && row.lat != null && row.lng != null),
  );
  spots.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  return spots[0] ? { lat: spots[0].lat, lng: spots[0].lng } : null;
}

/** System notification through the service worker (Android, and iPhone Home Screen app). */
async function systemNotify(ride: NearbyPending) {
  try {
    if (notificationPermission() !== "granted" || !("serviceWorker" in navigator)) return false;
    const registration = await navigator.serviceWorker.getRegistration("/");
    if (!registration) return false;
    const tag = `ride-${ride.id}`;
    // A server push with the same tag may already be on screen.
    const already = await registration.getNotifications({ tag }).catch(() => []);
    if (already.length) return true;
    const { title, body } = rideAlertText({ rideId: ride.id, pickup: ride.pickup_text, fare: ride.fare, distanceKm: ride.distanceKm });
    const options: NotificationOptions & { vibrate?: number[]; actions?: { action: string; title: string }[]; renotify?: boolean } = {
      body,
      tag,
      icon: "/brand/logo-v2/icon-192.png",
      badge: "/brand/logo-v2/icon-192.png",
      data: { url: partnerRequestPath(ride.id) },
      requireInteraction: true,
      vibrate: [220, 90, 220, 90, 320],
      actions: [
        { action: "accept", title: "গ্রহণ করুন" },
        { action: "see", title: "দেখুন" },
      ],
    };
    await registration.showNotification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Catch-up for approved partners: on open, on return to the app, when the network comes back,
 * and when Rider Mode goes Online, show nearby open requests that are still waiting.
 * Each request alerts once (seen ids in localStorage). The in-app card always shows;
 * the system notification shows where the phone allows it.
 */
export function RideCatchUp() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [isPartner, setIsPartner] = useState(false);
  const [queue, setQueue] = useState<NearbyPending[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);

  useEffect(() => {
    armNotificationSoundUnlock();
  }, []);

  useEffect(() => {
    if (loading || !userId) {
      setIsPartner(false);
      return;
    }
    const supabase = createClient();
    if (!supabase) return;
    let cancelled = false;
    void supabase
      .from("go_applications")
      .select("status")
      .eq("user_id", userId)
      .eq("role", "rider")
      .eq("status", "approved")
      .limit(1)
      .then(({ data }) => {
        if (!cancelled) setIsPartner(Boolean(data && data.length));
      });
    return () => {
      cancelled = true;
    };
  }, [loading, userId]);

  const catchUp = useCallback(async () => {
    if (!userId || !isPartner || running.current) return;
    if (document.visibilityState !== "visible") return;
    running.current = true;
    try {
      const supabase = createClient();
      if (!supabase) return;
      const me = await whereAmI(userId);
      if (!me) return;
      const since = new Date(Date.now() - CATCHUP_MAX_AGE_MS).toISOString();
      const { data, error } = await supabase
        .from("go_rides")
        .select(RIDE_FIELDS)
        .eq("status", "requested")
        .is("rider_id", null)
        .neq("kind", "hire")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error || !data) return;
      const nearby = pickNearbyPending(data as PendingRide[], me, userId);
      const focus = new URLSearchParams(window.location.search).get("request");
      const fresh = unseen(nearby, readSeen(storage()));
      // A request opened from a notification shows again even if it was seen.
      const focused = focus ? nearby.find((ride) => ride.id === focus) : undefined;
      const show = focused && !fresh.some((ride) => ride.id === focused.id) ? [focused, ...fresh] : fresh;
      if (!show.length) return;
      markSeen(storage(), show.map((ride) => ride.id));
      for (const ride of fresh.slice(0, 3)) void systemNotify(ride);
      setQueue((current) => {
        const known = new Set(current.map((ride) => ride.id));
        return [...current, ...show.filter((ride) => !known.has(ride.id))];
      });
      if (fresh.length) playNotificationTung();
    } finally {
      running.current = false;
    }
  }, [userId, isPartner]);

  useEffect(() => {
    if (!isPartner) return;
    void catchUp();
    const onVisible = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    const onOnline = () => void catchUp();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("sherides-rider-online", onOnline);
    const timer = window.setInterval(onVisible, POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("sherides-rider-online", onOnline);
      window.clearInterval(timer);
    };
  }, [isPartner, catchUp]);

  const ride = queue[0];
  if (!ride) return null;
  const { title, body } = rideAlertText({ rideId: ride.id, pickup: ride.pickup_text, fare: ride.fare, distanceKm: ride.distanceKm });

  function next() {
    setMessage(null);
    setQueue((current) => current.slice(1));
  }

  async function accept() {
    if (busy || !ride) return;
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.rpc("go_accept_ride", { p_ride_id: ride.id });
    setBusy(false);
    if (error) {
      setMessage(goErrorMessage(error));
      return;
    }
    setQueue([]);
    router.push(`/?flow=partner&trip=${ride.id}`);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ride-catchup-title"
      data-testid="ride-catchup-card"
      lang="bn"
      className="fixed inset-0 z-[1060] flex flex-col bg-[#140b2b]/55 backdrop-blur-[3px]"
    >
      <div className="mt-auto flex max-h-full flex-col rounded-t-[28px] bg-white px-5 pt-5 pb-[max(1rem,env(safe-area-inset-bottom))] text-[#2f2347] shadow-2xl">
        <div className="flex flex-col gap-2 overflow-y-auto">
          <p className="text-sm font-bold text-[#7044f5]">আপনার কাছে রাইড অপেক্ষা করছে</p>
          <h2 id="ride-catchup-title" className="text-2xl font-extrabold leading-tight">{title}</h2>
          <p className="text-base leading-snug">{body}</p>
          {queue.length > 1 ? <p className="text-sm text-[#5e5276]">আরও {queue.length - 1}টি রিকোয়েস্ট আছে</p> : null}
          {message ? <p role="alert" className="text-sm text-[#b3261e]">{message}</p> : null}
        </div>
        <div className="sticky bottom-0 mt-4 flex flex-col gap-2 bg-white">
          <button type="button" data-testid="ride-catchup-accept" disabled={busy} onClick={() => void accept()} className="btn btn-primary h-12 w-full text-base">
            {busy ? "গ্রহণ হচ্ছে…" : "গ্রহণ করুন / Accept"}
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              className="h-11 flex-1 rounded-full border-2 border-[#c9b6ff] bg-white text-base font-bold text-[#5b34d6]"
              onClick={() => {
                const id = ride.id;
                next();
                router.push(partnerRequestPath(id));
              }}
            >
              দেখুন
            </button>
            <button type="button" className="h-11 flex-1 rounded-full border-2 border-[#c9b6ff] bg-white text-base font-bold text-[#5b34d6]" onClick={next}>
              পরে
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
