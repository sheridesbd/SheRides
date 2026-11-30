"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type * as MapLibre from "maplibre-gl";
import { roadRoute, type GoPlace, type RoadRoute } from "@/lib/go";
import { DHAKA } from "./leaflet-loader";

type Props = { pickup: GoPlace | null; drop: GoPlace | null; rider?: GoPlace | null; me?: GoPlace | null; styleUrl: string; onFail?: () => void };

function meDot() {
  const el = document.createElement("div");
  el.setAttribute("aria-label", "You are here");
  el.style.cssText = "width:18px;height:18px;border-radius:50%;background:#2f6bff;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,107,255,.25),0 2px 6px rgba(0,0,0,.35)";
  return el;
}

/** Compass bearing (degrees) from a to b, so the map can turn b to the top of the screen. */
function bearing(a: GoPlace, b: GoPlace) {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

function pin(kind: "pickup" | "drop" | "rider", label: string) {
  const el = document.createElement("div");
  el.className = `sr-pin sr-pin-${kind}`;
  el.title = label;
  el.setAttribute("aria-label", label);
  el.innerHTML = "<span></span>";
  return el;
}

/**
 * Ride map that faces the way she travels: pickup at the bottom, destination ahead at the top.
 * Two fingers turn or tilt it; the compass button turns it back. Street names always stay upright.
 */
export function RouteUpMap({ pickup, drop, rider = null, me = null, styleUrl, onFail }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre.Map | null>(null);
  const libRef = useRef<typeof MapLibre | null>(null);
  const markersRef = useRef<MapLibre.Marker[]>([]);
  const meRef = useRef<MapLibre.Marker | null>(null);
  const onFailRef = useRef(onFail);
  useEffect(() => { onFailRef.current = onFail; }, [onFail]);
  const [ready, setReady] = useState(false);
  const [turned, setTurned] = useState(false);
  const [route, setRoute] = useState<RoadRoute | null>(null);
  const routeKey = pickup && drop ? `${pickup.lat},${pickup.lng};${drop.lat},${drop.lng}` : "";

  useEffect(() => {
    setRoute(null);
    if (!pickup || !drop) return;
    const ctrl = new AbortController();
    void roadRoute(pickup, drop, ctrl.signal).then((r) => { if (!ctrl.signal.aborted) setRoute(r); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  useEffect(() => {
    let cancelled = false;
    const cleanups: Array<() => void> = [];
    void (async () => {
      const mod = await import("maplibre-gl");
      const lib = ((mod as unknown as { default?: typeof MapLibre }).default ?? mod) as typeof MapLibre;
      (lib as unknown as { setWorkerUrl?: (url: string) => void }).setWorkerUrl?.("/vendor/maplibre-gl-worker-6.19.0.mjs");
      if (cancelled || !box.current) return;
      libRef.current = lib;
      const map = new lib.Map({
        container: box.current,
        style: styleUrl,
        center: [DHAKA.lng, DHAKA.lat],
        zoom: 12,
        attributionControl: { compact: true },
        pitchWithRotate: false,
      });
      // The box changes size when the map opens full screen; MapLibre does not notice that by itself.
      let observer: ResizeObserver | undefined;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => map.resize());
        observer.observe(box.current);
      }
      cleanups.push(() => observer?.disconnect());
      // If the style or tiles do not arrive in time (slow data, blocked host, old phone), hand over to the light map.
      const failTimer = window.setTimeout(() => { if (!cancelled) onFailRef.current?.(); }, 9000);
      cleanups.push(() => window.clearTimeout(failTimer));
      // Painted but empty (style/tiles never drew anything) counts as a failure too.
      map.once("idle", () => {
        window.clearTimeout(failTimer);
        const check = window.setTimeout(() => {
          if (cancelled) return;
          let drawn = 0;
          try { drawn = map.queryRenderedFeatures().length; } catch { drawn = 0; }
          if (drawn === 0) onFailRef.current?.();
        }, 2500);
        cleanups.push(() => window.clearTimeout(check));
      });
      // Only a turn made by her fingers shows the "face destination" button.
      map.on("rotate", (e) => { if ((e as { originalEvent?: Event }).originalEvent) setTurned(true); });
      map.on("load", () => {
        if (cancelled) return;
        map.addSource("sr-route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "sr-route-casing", type: "line", source: "sr-route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
        map.addLayer({ id: "sr-route-line", type: "line", source: "sr-route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#7244f2", "line-width": 5 } });
        mapRef.current = map;
        map.resize();
        setReady(true);
      });
    })().catch(() => { if (!cancelled) onFailRef.current?.(); });
    return () => {
      cancelled = true;
      for (const fn of cleanups) fn();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [styleUrl]);

  function faceRoute(animate: boolean) {
    const lib = libRef.current;
    const map = mapRef.current;
    if (!lib || !map) return;
    map.resize();
    const pts: [number, number][] = [];
    for (const p of [pickup, drop, rider]) if (p) pts.push([p.lng, p.lat]);
    if (route) for (const [lat, lng] of route.points) pts.push([lng, lat]);
    if (!pts.length) return;
    const turn = pickup && drop ? bearing(pickup, drop) : 0;
    if (pts.length === 1) {
      map.easeTo({ center: pts[0], zoom: 16, bearing: turn, duration: animate ? 600 : 0 });
    } else {
      const bounds = pts.reduce((b, p) => b.extend(p), new lib.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(bounds, { bearing: turn, padding: { top: 70, bottom: 50, left: 40, right: 40 }, maxZoom: 16, duration: animate ? 600 : 0 });
    }
    setTurned(false);
  }

  useEffect(() => {
    const lib = libRef.current;
    const map = mapRef.current;
    if (!ready || !lib || !map) return;
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];
    const add = (place: GoPlace | null, kind: "pickup" | "drop" | "rider", label: string) => {
      if (place) markersRef.current.push(new lib.Marker({ element: pin(kind, label) }).setLngLat([place.lng, place.lat]).addTo(map));
    };
    add(pickup, "pickup", "Pickup");
    add(drop, "drop", "Drop-off");
    add(rider, "rider", "Captain");
    const line = route
      ? route.points.map(([lat, lng]) => [lng, lat])
      : pickup && drop ? [[pickup.lng, pickup.lat], [drop.lng, drop.lat]] : [];
    const src = map.getSource("sr-route") as MapLibre.GeoJSONSource | undefined;
    src?.setData({ type: "FeatureCollection", features: line.length ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } }] : [] });
    map.setPaintProperty("sr-route-line", "line-opacity", route ? 1 : 0.5);
    faceRoute(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, rider?.lat, rider?.lng, route]);

  // Her own live position: only the dot moves, the view is not re-fitted on every GPS tick.
  useEffect(() => {
    const lib = libRef.current;
    const map = mapRef.current;
    if (!ready || !lib || !map) return;
    if (!me) {
      meRef.current?.remove();
      meRef.current = null;
      return;
    }
    if (meRef.current) meRef.current.setLngLat([me.lng, me.lat]);
    else meRef.current = new lib.Marker({ element: meDot() }).setLngLat([me.lng, me.lat]).addTo(map);
  }, [ready, me?.lat, me?.lng, me]);

  return (
    <div className="relative h-full min-h-[180px] overflow-hidden rounded-[28px] border border-[#e4d8ff] bg-[#efe7ff] shadow-[0_20px_50px_-24px_rgba(112,68,245,0.45)]">
      {/* MapLibre sets its own box to position:relative, which would collapse an inset-0 box to zero height; give it a plain filled wrapper instead. */}
      <div className="absolute inset-0">
        <div ref={box} style={{ width: "100%", height: "100%" }} />
      </div>
      {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-[#5e5276]">Map লোড হচ্ছে…</p>}
      <div className="pointer-events-none absolute left-3 top-3 z-[5] flex items-center gap-2 rounded-full border border-[#e4d8ff] bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#7044f5] shadow">
        <span className="h-2 w-2 rounded-full bg-[#3fd0c1]" /> Live map
        {route && <span className="normal-case tracking-normal text-[#2f2347]">· {route.km} km · ~{route.minutes} min</span>}
      </div>
      {ready && turned && (
        <button
          type="button"
          onClick={() => faceRoute(true)}
          className="absolute right-3 top-3 z-[5] grid h-10 w-10 place-items-center rounded-full border border-[#e4d8ff] bg-white text-[#7044f5] shadow"
          aria-label="Turn the map back to face the destination"
          title="Destination সামনে"
        >
          <span aria-hidden className="text-lg leading-none">⬆</span>
        </button>
      )}
    </div>
  );
}
