"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  canUseWebPush,
  enableNearbyAlerts,
  iosNeedsHomeScreen,
  loadPublicKey,
  notificationPermission,
  saveLocation,
  saveSubscription,
} from "@/lib/nearby-enable";

const DISMISS = "sherides-nearby-prompt-dismissed";
const SAVE_EVERY_MS = 45_000;

async function permissionState(name: "geolocation" | "notifications") {
  try {
    if (!navigator.permissions?.query) return "unknown" as const;
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return "unknown" as const;
  }
}

export function NearbyAlerts() {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const watchId = useRef(0);
  const lastSave = useRef(0);

  const stopWatch = useCallback(() => {
    if (!watchId.current || !navigator.geolocation) return;
    navigator.geolocation.clearWatch(watchId.current);
    watchId.current = 0;
  }, []);

  const startWatch = useCallback(() => {
    if (!userId || !navigator.geolocation || watchId.current) return;
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (pos.coords.accuracy > 5000) return;
        const now = Date.now();
        if (now - lastSave.current < SAVE_EVERY_MS) return;
        lastSave.current = now;
        void saveLocation(userId, pos.coords.latitude, pos.coords.longitude);
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 },
    );
  }, [userId]);

  useEffect(() => {
    function onWatch() {
      lastSave.current = 0;
      startWatch();
    }
    window.addEventListener("sherides-location-watch", onWatch);
    return () => window.removeEventListener("sherides-location-watch", onWatch);
  }, [startWatch]);

  useEffect(() => {
    if (loading) return;
    const preview =
      process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("pushPreview") === "1";
    if (preview) {
      setHint(iosNeedsHomeScreen());
      setOpen(true);
      return;
    }
    if (!userId) {
      setOpen(false);
      setHint(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const ios = iosNeedsHomeScreen();
        const key = await loadPublicKey();
        if (cancelled) return;
        const geo = await permissionState("geolocation");
        const notes = notificationPermission();
        if (cancelled) return;
        if (geo === "granted") startWatch();
        if (key && notes === "granted" && canUseWebPush()) {
          await saveSubscription(userId, key).catch(() => undefined);
        }
        if (cancelled) return;
        const dismissed = sessionStorage.getItem(DISMISS) === "1";
        const needLocation = geo !== "granted";
        const needPush = Boolean(key) && notes !== "granted" && canUseWebPush();
        setHint(ios);
        setOpen(!dismissed && (needLocation || needPush || ios));
      } catch {
        if (!cancelled) setOpen(false);
      }
    })();

    return () => {
      cancelled = true;
      stopWatch();
    };
  }, [loading, startWatch, stopWatch, userId]);

  function dismiss() {
    try {
      sessionStorage.setItem(DISMISS, "1");
    } catch {
      /* private mode */
    }
    setOpen(false);
  }

  async function allow() {
    if (!userId) {
      dismiss();
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = await enableNearbyAlerts(userId);
    if (result.ok) {
      lastSave.current = 0;
      startWatch();
      dismiss();
    } else {
      setMessage(result.message);
    }
    setBusy(false);
  }

  if (!open) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <section
        role="dialog"
        aria-labelledby="nearby-push-title"
        data-testid="nearby-push-prompt"
        lang="bn"
        className="card-surface pointer-events-auto mx-auto flex w-full max-w-md flex-col gap-3 p-4 shadow-2xl"
      >
        <div>
          <h2 id="nearby-push-title" className="text-base font-bold">কাছের রাইড নোটিফিকেশন</h2>
          <p className="mt-1 text-sm leading-relaxed">
            কেউ রাইড চাইলে ৮ কিলোমিটারের মধ্যে থাকা পার্টনারদের কাছে সাথে সাথে খবর যাবে। লোকেশন আর নোটিফিকেশন চালু রাখুন।
          </p>
        </div>
        {hint && (
          <p data-testid="ios-push-hint" className="rounded-2xl bg-[#7044f5]/10 px-3 py-2 text-sm leading-relaxed">
            iPhone-এ নোটিফিকেশন পেতে Safari-তে নিচের Share বাটনে চাপুন, তারপর <b>Add to Home Screen</b> বেছে নিন। এরপর হোম স্ক্রিনের SheRides আইকন থেকে অ্যাপ খুলুন। iOS 16.4 বা তার নতুন লাগবে।
          </p>
        )}
        {message && <p className="text-sm text-[#ffb4ab]">{message}</p>}
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary h-11 flex-1" disabled={busy} onClick={() => void allow()}>
            {busy ? "অপেক্ষা করুন…" : "অনুমতি দিন"}
          </button>
          <button type="button" className="btn btn-secondary h-11" disabled={busy} onClick={dismiss}>
            এখন নয়
          </button>
        </div>
      </section>
    </div>
  );
}
