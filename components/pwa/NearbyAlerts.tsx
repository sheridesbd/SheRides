"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";

const DISMISS = "sherides-nearby-prompt-dismissed";
const SAVE_EVERY_MS = 45_000;

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function iosNeedsHomeScreen() {
  const ua = navigator.userAgent || "";
  const touchMac = navigator.maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || touchMac;
  if (!ios) return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return !standalone;
}

function canUseWebPush() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function notificationPermission() {
  if (!("Notification" in window)) return "unsupported" as const;
  return Notification.permission;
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

async function loadPublicKey() {
  try {
    const res = await fetch("/api/push/config", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { publicKey?: unknown };
    return typeof data.publicKey === "string" && data.publicKey.length > 0 ? data.publicKey : null;
  } catch {
    return null;
  }
}

async function saveLocation(userId: string, lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const supabase = createClient();
  if (!supabase) return;
  await supabase.from("user_last_locations").upsert({ user_id: userId, lat, lng }, { onConflict: "user_id" });
}

async function saveSubscription(userId: string, applicationServerKey: string) {
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(applicationServerKey),
    }));
  const json = subscription.toJSON();
  const endpoint = json.endpoint ?? "";
  const p256dh = json.keys?.p256dh ?? "";
  const auth = json.keys?.auth ?? "";
  if (!endpoint || !p256dh || !auth) return;
  await fetch("/api/push/subscription", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint, p256dh, auth }),
  }).catch(() => undefined);
  const supabase = createClient();
  if (!supabase) return;
  await supabase.from("push_subscriptions").upsert(
    { user_id: userId, endpoint, p256dh, auth },
    { onConflict: "user_id,endpoint" },
  );
}

export function NearbyAlerts() {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const publicKey = useRef<string | null>(null);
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
        publicKey.current = key;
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
    try {
      if (publicKey.current && canUseWebPush()) {
        const permission = await Notification.requestPermission();
        if (permission === "granted") await saveSubscription(userId, publicKey.current);
      }
      if (navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              lastSave.current = 0;
              void saveLocation(userId, pos.coords.latitude, pos.coords.longitude);
              startWatch();
              resolve();
            },
            () => resolve(),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
          );
        });
      }
      dismiss();
    } catch {
      setMessage("অনুমতি নেওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।");
    } finally {
      setBusy(false);
    }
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
