// Network-only SheRides PWA service worker, plus Web Push.
// No fetch interception: navigation and API calls always use the network.
// Old SheRides offline caches are removed during activation.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("sherides-")).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Only same-site "/open?n=<uuid>" links are ever opened from a push.
function target(data) {
  return data && /^\/open\?n=[0-9a-f-]{36}$/i.test(data.url) ? data.url : "/notifications";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* Show the generic text. */
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const watching = windows.filter((client) => client.visibilityState === "visible");
    // SheRides is on screen: the page shows the update itself. Safari requires a visible
    // notification for every push, so there it is always shown.
    const agent = self.navigator.userAgent;
    const safari = /Safari/.test(agent) ? !/Chrome|Chromium|Edg/.test(agent) : /iPhone|iPad/.test(agent);
    if (watching.length && !safari) {
      watching.forEach((client) => client.postMessage({ type: "sherides-refresh" }));
      return;
    }
    await self.registration.showNotification("SheRides", {
      body: typeof data.body === "string" ? data.body : "আপনার জন্য একটি নতুন আপডেট আছে।",
      // The same notification replaces itself instead of stacking.
      tag: typeof data.id === "string" ? data.id : "sherides",
      icon: "/brand/violet-mint/icon-192.png",
      badge: "/brand/violet-mint/icon-48.png",
      data: { url: target(data) },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = target(event.notification.data);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => "navigate" in client);
    if (open) {
      try {
        await open.focus();
        await open.navigate(url);
        return;
      } catch {
        /* Not controlled by this worker: open a new window instead. */
      }
    }
    await self.clients.openWindow(url);
  })());
});
