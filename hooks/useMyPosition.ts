"use client";

import { useEffect, useState } from "react";

export type MyPosition = { lat: number; lng: number; accuracy: number };

/** Follows the phone's real GPS position live (no cached fixes). Returns null until the first fix. */
export function useMyPosition(enabled: boolean): MyPosition | null {
  const [pos, setPos] = useState<MyPosition | null>(null);
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [enabled]);
  return pos;
}
