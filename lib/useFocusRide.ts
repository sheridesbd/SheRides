"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

/** Scrolls to and outlines the booking named by ?ride= once its card is on screen. */
export function useFocusRide(ready: unknown) {
  const ride = useSearchParams().get("ride");
  useEffect(() => {
    if (!ride || !/^[0-9a-f-]{36}$/i.test(ride)) return;
    const card = document.querySelector<HTMLElement>(`[data-ride="${ride}"]`);
    if (!card) return;
    card.scrollIntoView({ block: "center" });
    card.style.outline = "3px solid #7044f5";
    card.style.outlineOffset = "3px";
  }, [ride, ready]);
}
