// SheRides service worker.
// Takes over immediately on a new deploy, serves HTML from the network first,
// and shows nearby ride Web Push notifications.
const CACHE = "sherides-v5";

// A new worker waits until the open app posts SKIP_WAITING.
// The page only does that after she taps Update, so an install is not replaced by itself.
self.addEventListener("install", () => {
  /* stay waiting */
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("sherides-") && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        client.postMessage({ type: "sherides-updated" });
      }
    })(),
  );
});

function bypass(pathname) {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/admin-login" ||
    pathname.startsWith("/admin-login/") ||
    pathname.startsWith("/_next/")
  );
}

function isDocument(request) {
  if (request.mode === "navigate") return true;
  const accept = request.headers.get("accept") || "";
  return accept.includes("text/html");
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request, { cache: "no-store" });
    if (fresh && fresh.ok && fresh.type === "basic") {
      await cache.put(request, fresh.clone());
    }
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (bypass(url.pathname) || !isDocument(request)) return;
  event.respondWith(networkFirst(request));
});

function sameOriginUrl(raw) {
  try {
    const url = new URL(raw || "/?flow=partner", self.location.origin);
    if (url.origin !== self.location.origin) return `${self.location.origin}/?flow=partner`;
    return url.href;
  } catch {
    return `${self.location.origin}/?flow=partner`;
  }
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "নতুন রাইড রিকোয়েস্ট",
    body: "আপনার ৮ কিমির মধ্যে কেউ রাইড চাইছে। চাপুন, রিকোয়েস্ট খুলবে।",
    url: "/?flow=partner",
    tag: "ride-request",
  };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    /* keep the Bangla fallback */
  }
  const isRide = payload.kind === "ride-request" || String(payload.tag || "").startsWith("ride-");
  const options = {
    body: payload.body,
    icon: "/brand/logo-v2/icon-192.png",
    badge: "/brand/logo-v2/icon-192.png",
    tag: payload.tag || "ride-request",
    renotify: true,
    silent: false,
    data: { url: payload.url || "/?flow=partner" },
  };
  if (isRide) {
    // Android shows these; iPhone ignores vibrate/actions/requireInteraction and plays the default sound.
    options.vibrate = [220, 90, 220, 90, 320];
    options.requireInteraction = true;
    options.timestamp = Date.now();
    options.actions = [
      { action: "accept", title: "গ্রহণ করুন" },
      { action: "see", title: "দেখুন" },
    ];
  }
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Accept and See both open the request card (distance, fare, Accept); nothing is accepted without a tap in the app.
  const target = sameOriginUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (!client.url.startsWith(self.location.origin) || !("navigate" in client) || !("focus" in client)) continue;
        try {
          await client.navigate(target);
          await client.focus();
          return;
        } catch {
          /* open a fresh window below */
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// The browser can replace a push subscription (expiry, key rotation). Subscribe again and save it,
// so a rider keeps getting ride alerts without opening Profile.
function base64UrlToBytes(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch("/api/push/config", { cache: "no-store", credentials: "same-origin" });
        const config = res.ok ? await res.json() : null;
        if (!config || typeof config.publicKey !== "string" || !config.publicKey) return;
        const fresh =
          (event.newSubscription) ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: base64UrlToBytes(config.publicKey),
          }));
        const json = fresh.toJSON();
        if (!json.endpoint || !json.keys) return;
        await fetch("/api/push/subscription", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth }),
        });
      } catch {
        /* the next app open saves the subscription again */
      }
    })(),
  );
});
