import { createClient } from "@/lib/supabase/client";

export function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function iosNeedsHomeScreen() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const touchMac = navigator.maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || touchMac;
  if (!ios) return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return !standalone;
}

export function canUseWebPush() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function notificationPermission() {
  if (typeof Notification === "undefined") return "unsupported" as const;
  return Notification.permission;
}

export async function loadPublicKey() {
  try {
    const res = await fetch("/api/push/config", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { publicKey?: unknown };
    return typeof data.publicKey === "string" && data.publicKey.length > 0 ? data.publicKey : null;
  } catch {
    return null;
  }
}

export async function saveLocation(userId: string, lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const supabase = createClient();
  if (!supabase) return;
  await supabase.from("user_last_locations").upsert({ user_id: userId, lat, lng }, { onConflict: "user_id" });
}

export async function saveSubscription(userId: string, applicationServerKey: string) {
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

export type EnableResult = {
  ok: boolean;
  iosHint: boolean;
  granted: boolean;
  message: string | null;
};

/** Ask for notification and location, then store the push subscription and the latest fix. */
export async function enableNearbyAlerts(userId: string): Promise<EnableResult> {
  const iosHint = iosNeedsHomeScreen();
  try {
    const key = await loadPublicKey();
    if (key && canUseWebPush()) {
      const permission = await Notification.requestPermission();
      if (permission === "granted") await saveSubscription(userId, key);
      if (permission === "denied") {
        return {
          ok: false,
          iosHint,
          granted: false,
          message: "ফোনের সেটিংসে Notification অনুমতি দিন। iPhone হলে আগে Home Screen-এ যোগ করুন।",
        };
      }
    }
    if (navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            void saveLocation(userId, pos.coords.latitude, pos.coords.longitude);
            window.dispatchEvent(new Event("sherides-location-watch"));
            resolve();
          },
          () => resolve(),
          { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
        );
      });
    }
    return { ok: true, iosHint, granted: notificationPermission() === "granted", message: null };
  } catch {
    return { ok: false, iosHint, granted: false, message: "অনুমতি নেওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।" };
  }
}

// ---------------------------------------------------------------------------
// Gesture-safe flow (v2). The key is loaded before the tap, and the tap asks
// Notification permission first, before any await, so iPhone Safari keeps the gesture.
// The older enableNearbyAlerts above stays for callers that still use it.
// ---------------------------------------------------------------------------

let preloadedKey: Promise<string | null> | null = null;

/** Call on mount so the key is ready when she taps. */
export function preloadPublicKey() {
  if (!preloadedKey) {
    preloadedKey = loadPublicKey().then((key) => {
      if (!key) preloadedKey = null;
      return key;
    });
  }
  return preloadedKey;
}

export function isIos() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const touchMac = navigator.maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(ua);
  return /iPhone|iPad|iPod/i.test(ua) || touchMac;
}

/** Must be called directly from the click handler. */
export function enableNearbyAlertsFromTap(userId: string): Promise<EnableResult> {
  const iosHint = iosNeedsHomeScreen();
  // First thing inside the tap: the permission prompt.
  const asked: Promise<NotificationPermission | "unsupported"> = canUseWebPush()
    ? Notification.requestPermission()
    : Promise.resolve(notificationPermission());
  return (async () => {
    try {
      const permission = await asked;
      if (permission === "denied") {
        return {
          ok: false,
          iosHint,
          granted: false,
          message: "ফোনের সেটিংসে Notification অনুমতি দিন। iPhone হলে আগে Home Screen-এ যোগ করুন।",
        };
      }
      if (permission === "granted") {
        const key = await preloadPublicKey();
        if (key) await saveSubscription(userId, key);
      }
      if (navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              void saveLocation(userId, pos.coords.latitude, pos.coords.longitude);
              window.dispatchEvent(new Event("sherides-location-watch"));
              resolve();
            },
            () => resolve(),
            { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
          );
        });
      }
      return { ok: true, iosHint, granted: notificationPermission() === "granted", message: null };
    } catch {
      return { ok: false, iosHint, granted: false, message: "অনুমতি নেওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।" };
    }
  })();
}
