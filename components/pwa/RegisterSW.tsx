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

  // One premium tap target: "SheRides Update". Nothing else on it.
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="app-update-title" className="fixed inset-0 z-[1100] flex items-end justify-center bg-[#140b2b]/45 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] backdrop-blur-[3px] sm:items-center">
      <button
        type="button"
        data-testid="app-update-prompt"
        disabled={busy}
        onClick={() => void update()}
        className="sr-update-card relative flex w-full max-w-xs items-center gap-3 overflow-hidden rounded-[28px] bg-gradient-to-br from-[#7044f5] via-[#8b5cf6] to-[#2dd4bf] p-[3px] text-left shadow-[0_18px_50px_-12px_rgba(112,68,245,0.65)] transition-transform active:scale-[0.97] disabled:opacity-80"
      >
        <span className="flex w-full items-center gap-3 rounded-[25px] bg-[#1b1233]/90 px-4 py-4">
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#a78bfa] to-[#2dd4bf]">
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" className={busy ? "animate-spin" : ""}>
              <path fill="#fff" d="M12 4a8 8 0 0 1 7.75 6h-2.1A6 6 0 0 0 7.76 7.76L10 10H4V4l2.35 2.35A7.97 7.97 0 0 1 12 4Zm-7.75 10h2.1a6 6 0 0 0 9.89 2.24L14 14h6v6l-2.35-2.35A8 8 0 0 1 4.25 14Z" />
            </svg>
          </span>
          <span id="app-update-title" className="flex-1 text-lg font-extrabold tracking-tight text-white">
            {busy ? "Updating…" : "SheRides Update"}
          </span>
        </span>
      </button>
    </div>
  );
}
