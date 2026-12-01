"use client";

import { useEffect } from "react";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

/** True while someone is typing, so an automatic refresh never wipes a half-filled form. */
function isTyping() {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

export function RegisterSW() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let registration: ServiceWorkerRegistration | undefined;

    // A newer deploy exists: reload once, silently, as soon as the app is opened or brought back.
    async function refreshIfOutdated() {
      if (BUILD_ID === "dev" || document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { id } = (await res.json()) as { id?: string };
        if (!id || id === "dev" || id === BUILD_ID || cancelled) return;
        if (isTyping()) return; // try again on the next focus
        const key = "sr-build-reload";
        if (sessionStorage.getItem(key) === id) return; // never loop
        sessionStorage.setItem(key, id);
        void registration?.update().catch(() => undefined);
        window.location.reload();
      } catch {
        // offline or storage blocked: keep the current version
      }
    }

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      void registration?.update().catch(() => undefined);
      void refreshIfOutdated();
    }

    async function setup() {
      // Clear legacy offline caches, but retain an active service worker
      // so supported browsers can install the PWA.
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((key) => key.startsWith("sherides-")).map((key) => caches.delete(key)));
      }
      if (cancelled) return;
      registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      void refreshIfOutdated();
    }

    void setup().catch(() => undefined);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(onVisible, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
