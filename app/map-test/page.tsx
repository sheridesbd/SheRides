"use client";

import { useEffect, useState } from "react";
import { RideMap } from "@/components/go/RideMap";
import "@/components/public-app/public-app.css";

const pickup = { label: "Pickup", lat: 23.7525, lng: 90.3906 };
const drop = { label: "Drop-off", lat: 23.7646, lng: 90.3897 };

/** Public self-check page: shows the ride map with sample points and which map mode is running. */
export default function MapTestPage() {
  const [mode, setMode] = useState("starting…");
  useEffect(() => {
    const id = window.setInterval(() => {
      setMode(document.querySelector("[data-map-mode]")?.getAttribute("data-map-mode") ?? "starting…");
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 p-4">
      <h1 className="text-lg font-bold">Map self-check</h1>
      <p className="text-sm">Map mode: <strong data-testid="mode">{mode}</strong></p>
      <div className="h-[320px]"><RideMap pickup={pickup} drop={drop} showMe /></div>
    </main>
  );
}
