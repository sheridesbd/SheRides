// Browser side of Web Push. Support is detected from the browser's features, never from a phone brand.
import { createClient } from "./supabase/client";

// "unconfigured": this deployment has no push key yet, so no button is shown.
export type PushState = "unconfigured" | "unsupported" | "ios-needs-home-screen" | "denied" | "off" | "on";

export function pushSupport(env: {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  ios: boolean;
  standalone: boolean;
}): "ok" | "unsupported" | "ios-needs-home-screen" {
  // iPhone and iPad only offer Web Push to a site added to the Home Screen.
  if (env.ios && !env.standalone) return "ios-needs-home-screen";
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "ok" : "unsupported";
}

// Some browsers never answer when their push service cannot be reached.
function within<T>(work: Promise<T>, ms = 45000): Promise<T> {
  return Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("push service did not answer")), ms))]);
}

export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function support() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return pushSupport({
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    ios,
    standalone: window.matchMedia("(display-mode: standalone)").matches || Boolean(nav.standalone),
  });
}

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function save(subscription: PushSubscription) {
  const supabase = createClient();
  if (!supabase) throw new Error("not configured");
  const json = subscription.toJSON();
  const { error } = await supabase.rpc("go_save_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth: json.keys?.auth ?? "",
    p_user_agent: navigator.userAgent,
  });
  if (error) throw new Error(error.message);
}

/** What this browser can do right now. Never asks for permission. */
export async function pushState(): Promise<PushState> {
  if (!VAPID_PUBLIC_KEY) return "unconfigured";
  const ok = support();
  if (ok !== "ok") return ok;
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const existing = await currentSubscription();
  if (!existing) return "off";
  // "On" only if the server also knows this browser as one of this member's devices.
  const supabase = createClient();
  if (!supabase) return "off";
  const { data } = await supabase.from("push_subscriptions").select("id").eq("endpoint", existing.endpoint);
  return data?.length ? "on" : "off";
}

/** Call only from a tap: this is where the browser's permission question appears. */
export async function enablePush(): Promise<PushState> {
  const ok = support();
  if (ok !== "ok") return ok;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const registration = await within(navigator.serviceWorker.ready);
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await within(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) })));
  await save(subscription);
  return "on";
}

/** Turns this browser off (also at sign-out, so the next person does not get her alerts). */
export async function disablePush() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  await createClient()?.rpc("go_remove_push_subscription", { p_endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
