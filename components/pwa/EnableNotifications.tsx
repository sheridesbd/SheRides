"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { enableNearbyAlertsFromTap, iosNeedsHomeScreen, notificationPermission, preloadPublicKey } from "@/lib/nearby-enable";

/** A visible Profile control. The login sheet can be dismissed, and iPhone needs Home Screen first. */
export function EnableNotifications() {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [granted, setGranted] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setGranted(notificationPermission() === "granted");
    setIosHint(iosNeedsHomeScreen());
    void preloadPublicKey();
  }, []);

  async function enable() {
    if (!user?.id || busy) return;
    // Permission is asked inside the tap, before anything else.
    const pending = enableNearbyAlertsFromTap(user.id);
    setBusy(true);
    setMessage(null);
    const result = await pending;
    setGranted(result.granted);
    setIosHint(result.iosHint);
    setMessage(result.message);
    setBusy(false);
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5 md:w-auto">
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy || !user}
        className="btn btn-secondary h-11 min-h-11 px-4 text-sm"
      >
        {busy ? "অপেক্ষা করুন…" : granted ? "Notification চালু আছে" : "Notification চালু করুন"}
      </button>
      <p className="max-w-xs text-xs leading-snug text-secondary">
        লোকেশন আর নোটিফিকেশন দুটোই অনুমতি দিন।
        {iosHint ? " iPhone-এ আগে Share → Add to Home Screen, তারপর হোমের আইকন থেকে খুলুন (iOS 16.4+)।" : ""}
      </p>
      {message ? <p className="max-w-xs text-xs text-error">{message}</p> : null}
    </div>
  );
}
