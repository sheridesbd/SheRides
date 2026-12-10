"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  canUseWebPush,
  enableNearbyAlertsFromTap,
  iosNeedsHomeScreen,
  notificationPermission,
  preloadPublicKey,
  saveLocation,
  saveSubscription,
} from "@/lib/nearby-enable";

const ASKED = "sherides-alert-asked";
const ASKED_AT = "sherides-alert-asked-at";
const HOME_CARD_AT = "sherides-ios-home-card-at";
const SAVE_EVERY_MS = 45_000;
/** "এখন নয়" hides the prompt for a few days, then it is offered again. */
export const REOFFER_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

function askedRecently(key = ASKED_AT) {
  try {
    const at = Number(localStorage.getItem(key) ?? "0");
    return Number.isFinite(at) && at > 0 && Date.now() - at < REOFFER_AFTER_MS;
  } catch {
    return false;
  }
}

function alreadyAsked() {
  // The old one-time flag ("1") no longer blocks for ever; only a recent timestamp does.
  return askedRecently(ASKED_AT);
}

function rememberAsked(key = ASKED_AT) {
  try {
    localStorage.setItem(key, String(Date.now()));
    if (key === ASKED_AT) localStorage.setItem(ASKED, "1");
  } catch {
    /* private mode */
  }
}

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
  const [homeCard, setHomeCard] = useState(false);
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

  // iPhone in a Safari tab cannot get Web Push. Show a full-screen Add to Home Screen card (every few days).
  useEffect(() => {
    if (loading) return;
    const path = window.location.pathname;
    if (path.startsWith("/admin") || path.startsWith("/download") || path.startsWith("/track")) return;
    const forced = new URLSearchParams(window.location.search).get("homeCardPreview") === "1";
    if (forced || (iosNeedsHomeScreen() && !askedRecently(HOME_CARD_AT))) setHomeCard(true);
  }, [loading]);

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
        const key = await preloadPublicKey();
        if (cancelled) return;
        const geo = await permissionState("geolocation");
        const notes = notificationPermission();
        if (cancelled) return;
        if (geo === "granted") startWatch();
        if (key && notes === "granted" && canUseWebPush()) {
          await saveSubscription(userId, key).catch(() => undefined);
        }
        if (cancelled) return;
        setHint(ios);
        const canAsk = notes === "default" && !alreadyAsked();
        setOpen(Boolean(key) && canUseWebPush() && canAsk);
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
    rememberAsked();
    setOpen(false);
  }

  function closeHomeCard() {
    rememberAsked(HOME_CARD_AT);
    setHomeCard(false);
  }

  async function allow() {
    if (!userId) {
      dismiss();
      return;
    }
    // Ask first, inside the tap (iPhone keeps the gesture only before any await).
    const pending = enableNearbyAlertsFromTap(userId);
    setBusy(true);
    setMessage(null);
    rememberAsked();
    const result = await pending;
    if (result.ok) {
      lastSave.current = 0;
      startWatch();
      dismiss();
    } else {
      setMessage(result.message);
    }
    setBusy(false);
  }

  if (homeCard) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-home-title"
        data-testid="ios-home-card"
        lang="bn"
        className="fixed inset-0 z-[1080] flex flex-col bg-[#F4EBFE] px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-[#2f2347]"
      >
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto">
          <h2 id="ios-home-title" className="text-2xl font-extrabold leading-tight">iPhone-এ রাইডের Notification পেতে</h2>
          <p className="text-base leading-snug">
            Safari-তে খোলা থাকলে iPhone notification দেয় না। SheRides একবার Home Screen-এ যোগ করুন, তারপর হোমের আইকন থেকে খুলুন (iOS 16.4 বা নতুন)।
          </p>
          <ol className="flex flex-col gap-3 text-base">
            <li className="rounded-2xl bg-white p-4 shadow-sm"><b>১.</b> নিচে মাঝখানের <b>Share</b> বাটন চাপুন</li>
            <li className="rounded-2xl bg-white p-4 shadow-sm"><b>২.</b> নিচে স্ক্রল করে <b>Add to Home Screen</b> চাপুন</li>
            <li className="rounded-2xl bg-white p-4 shadow-sm"><b>৩.</b> উপরে ডানদিকে <b>Add</b> চাপুন, তারপর হোমের SheRides আইকন থেকে খুলুন</li>
          </ol>
        </div>
        <div className="sticky bottom-0 flex flex-col gap-2 bg-[#F4EBFE] pt-3">
          <button type="button" className="btn btn-primary h-12 w-full text-base" onClick={closeHomeCard}>
            বুঝেছি / Got it
          </button>
          <button type="button" className="h-11 w-full text-sm font-semibold text-[#7044f5]" onClick={closeHomeCard}>
            এখন নয়
          </button>
        </div>
      </div>
    );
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
          <h2 id="nearby-push-title" className="text-base font-bold">নোটিফিকেশন</h2>
          <p className="mt-1 text-sm leading-snug">রাইডের খবর পেতে লোকেশন ও নোটিফিকেশন চালু করুন।</p>
        </div>
        {hint && (
          <p data-testid="ios-push-hint" className="rounded-xl bg-[#7044f5]/10 px-3 py-2 text-sm leading-snug">
            iPhone: Share → Add to Home Screen, তারপর আইকন থেকে খুলুন (iOS 16.4+)।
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
