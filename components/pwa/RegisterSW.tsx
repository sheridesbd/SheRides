"use client";

import { useEffect, useRef, useState } from "react";
import { UPDATE_CHECK_MS, shouldOfferUpdate } from "@/lib/app-update";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

/**
 * Installed phones keep the app. A newer deploy shows a small Update popup.
 * The tap tells the waiting service worker to take over, then the page reloads.
 */
export function RegisterSW() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const reloading = useRef(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("updatePreview") === "1") setOpen(true);
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let registration: ServiceWorkerRegistration | undefined;

    function offer() {
      if (!cancelled) setOpen(true);
    }

    function noteWorker(worker: ServiceWorker | null) {
      if (!worker || !navigator.serviceWorker.controller) return;
      if (worker.state === "installed") offer();
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) offer();
      });
    }

    async function check() {
      try {
        await registration?.update();
      } catch {
        /* offline */
      }
      if (cancelled) return;
      const waiting = Boolean(registration?.waiting && navigator.serviceWorker.controller);
      if (waiting) offer();
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { id?: unknown };
        const remoteId = typeof body.id === "string" ? body.id : null;
        if (shouldOfferUpdate({ buildId: BUILD_ID, remoteId, hasWaitingWorker: waiting })) offer();
      } catch {
        /* offline: the waiting worker is still enough */
      }
    }

    function onControllerChange() {
      if (reloading.current) window.location.reload();
    }

    async function setup() {
      registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      if (cancelled) return;
      // First install has no controller. Let that worker start without a popup.
      if (!navigator.serviceWorker.controller) {
        const fresh = registration.waiting || registration.installing;
        fresh?.addEventListener("statechange", () => {
          if (!navigator.serviceWorker.controller && registration?.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        });
        if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      } else {
        noteWorker(registration.waiting);
        noteWorker(registration.installing);
        registration.addEventListener("updatefound", () => noteWorker(registration?.installing ?? null));
      }
      void check();
    }

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      void check();
    }

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void setup().catch(() => undefined);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(onVisible, UPDATE_CHECK_MS);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  async function update() {
    if (busy || reloading.current) return;
    setBusy(true);
    reloading.current = true;
    if (!("serviceWorker" in navigator)) {
      window.location.reload();
      return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      await registration?.update();
      const worker = registration?.waiting || registration?.installing;
      if (worker) {
        worker.postMessage({ type: "SKIP_WAITING" });
        window.setTimeout(() => window.location.reload(), 1500);
        return;
      }
    } catch {
      /* fall through to a normal reload */
    }
    window.location.reload();
  }

  if (!open) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1100] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <section
        role="dialog"
        aria-labelledby="app-update-title"
        data-testid="app-update-prompt"
        className="pointer-events-auto mx-auto flex w-full max-w-sm items-center gap-3 rounded-2xl bg-white p-3 shadow-2xl"
      >
        <p id="app-update-title" className="min-w-0 flex-1 text-sm font-bold leading-snug text-[#251b3a]">
          নতুন update এসেছে
        </p>
        <button
          type="button"
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-[#7044f5] px-4 text-sm font-bold text-white disabled:opacity-60"
          disabled={busy}
          onClick={() => void update()}
        >
          {busy ? "হচ্ছে…" : "Update"}
        </button>
      </section>
    </div>
  );
}
