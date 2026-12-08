"use client";

import { useEffect, useState } from "react";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

/** True while someone is typing, so an automatic refresh never wipes a half-filled form. */
function isTyping() {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

export function RegisterSW() {
  const [toast, setToast] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let registration: ServiceWorkerRegistration | undefined;
    let reloading = false;
    // The first install has no controller yet. Only a later deploy should refresh the open page.
    const hadController = Boolean(navigator.serviceWorker.controller);

    function reloadOnce() {
      if (cancelled || reloading) return;
      if (isTyping()) {
        window.setTimeout(reloadOnce, 4000);
        return;
      }
      const key = "sr-sw-reload-at";
      const last = Number(sessionStorage.getItem(key) || 0);
      if (Date.now() - last < 15000) return;
      sessionStorage.setItem(key, String(Date.now()));
      reloading = true;
      setToast(true);
      window.setTimeout(() => window.location.reload(), 1200);
    }

    function onMessage(event: MessageEvent) {
      if (!hadController) return;
      if (event.data?.type === "sherides-updated") reloadOnce();
    }

    // A newer deploy exists: reload once, silently, as soon as the app is opened or brought back.
    async function refreshIfOutdated() {
      if (BUILD_ID === "dev" || document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { id } = (await res.json()) as { id?: string };
        if (!id || id === "dev" || id === BUILD_ID || cancelled) return;
        if (isTyping()) return;
        const key = "sr-build-reload";
        if (sessionStorage.getItem(key) === id) return;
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
      if (cancelled) return;
      registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      void refreshIfOutdated();
    }

    navigator.serviceWorker.addEventListener("message", onMessage);
    void setup().catch(() => undefined);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(onVisible, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  if (!toast) return null;
  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-[3000] -translate-x-1/2 rounded-full bg-[#251b3a] px-4 py-2 text-sm font-semibold text-white shadow-lg"
    >
      নতুন version এসেছে
    </div>
  );
}
