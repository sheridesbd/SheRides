"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { roadRoute, type GoPlace, type RoadRoute } from "@/lib/go";
import { DHAKA, VECTOR_STYLE, hasWebGL, loadLeaflet, pinIcon, tileLayer } from "./leaflet-loader";
import { RouteUpMap } from "./RouteUpMap";
import { useMyPosition } from "@/hooks/useMyPosition";

/** Flat north-up fallback for phones without WebGL. */
function LeafletRideMap({ pickup, drop, rider = null, me = null }: { pickup: GoPlace | null; drop: GoPlace | null; rider?: GoPlace | null; me?: GoPlace | null }) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const meRef = useRef<Leaflet.CircleMarker | null>(null);
  const libRef = useRef<typeof Leaflet | null>(null);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<RoadRoute | null>(null);
  const routeKey = pickup && drop ? `${pickup.lat},${pickup.lng};${drop.lat},${drop.lng}` : "";

  // Ask a road router for the real street path; until it answers (or if it fails) a dashed straight guide is shown.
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
    let observer: ResizeObserver | undefined;
    void loadLeaflet().then((L) => {
      if (cancelled || !box.current) return;
      libRef.current = L;
      const map = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([DHAKA.lat, DHAKA.lng], 12);
      map.attributionControl.setPrefix(false);
      // Plain picture tiles: light and reliable on any phone, so this is also the safety net.
      tileLayer(L, "street").addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
      // Opening / closing the full-screen map changes the box size.
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(box.current);
      }
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    const points: [number, number][] = [];
    const add = (place: GoPlace | null, kind: "pickup" | "drop" | "rider", label: string) => {
      if (!place) return;
      L.marker([place.lat, place.lng], { icon: pinIcon(L, kind), title: label }).bindTooltip(label).addTo(layer);
      points.push([place.lat, place.lng]);
    };
    add(pickup, "pickup", "Pickup");
    add(drop, "drop", "Drop-off");
    add(rider, "rider", "Captain");
    if (pickup && drop) {
      if (route) {
        L.polyline(route.points, { color: "#ffffff", weight: 9, opacity: 0.95, lineCap: "round", lineJoin: "round" }).addTo(layer);
        L.polyline(route.points, { color: "#7244f2", weight: 5, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(layer);
        points.push(...route.points);
      } else {
        L.polyline([[pickup.lat, pickup.lng], [drop.lat, drop.lng]], { color: "#7244f2", weight: 3, opacity: 0.45, dashArray: "6 10" }).addTo(layer);
      }
    }
    // Pins sit above the route line.
    layer.eachLayer((l) => { if (l instanceof L.Marker) l.setZIndexOffset(1000); });
    if (points.length === 1) map.setView(points[0], 16);
    else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
  }, [ready, pickup, drop, rider, route]);

  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;
    if (!me) {
      meRef.current?.remove();
      meRef.current = null;
      return;
    }
    if (meRef.current) meRef.current.setLatLng([me.lat, me.lng]);
    else meRef.current = L.circleMarker([me.lat, me.lng], { radius: 8, color: "#ffffff", weight: 3, fillColor: "#2f6bff", fillOpacity: 1, interactive: false }).addTo(map);
  }, [ready, me]);

  return (
    <div className="relative h-full min-h-[180px] overflow-hidden rounded-[28px] border border-[#e4d8ff] bg-[#efe7ff] shadow-[0_20px_50px_-24px_rgba(112,68,245,0.45)]">
      <div ref={box} className="absolute inset-0" />
      {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-[#5e5276]">Map লোড হচ্ছে…</p>}
      <div className="pointer-events-none absolute left-3 top-3 z-[500] flex items-center gap-2 rounded-full border border-[#e4d8ff] bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#7044f5] shadow">
        <span className="h-2 w-2 rounded-full bg-[#3fd0c1]" /> Live map
        {route && <span className="normal-case tracking-normal text-[#2f2347]">· {route.km} km · ~{route.minutes} min</span>}
      </div>
    </div>
  );
}

/** Live ride map. On normal phones it turns so pickup is at the bottom and the destination ahead at the top. */
export function RideMap(props: { pickup: GoPlace | null; drop: GoPlace | null; rider?: GoPlace | null; showMe?: boolean }) {
  const { showMe = false, ...mapProps } = props;
  const mine = useMyPosition(showMe);
  const me = mine ? { label: "You", lat: mine.lat, lng: mine.lng } : null;
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [vectorFailed, setVectorFailed] = useState(false);
  useEffect(() => setWebgl(hasWebGL()), []);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [full]);
  if (webgl === null) return <div className="h-full rounded-[28px] bg-[#efe7ff]" />;
  return (
    // Small on the ride screen; one tap opens the whole map, ✕ makes it small again.
    <div data-map-mode={webgl && !vectorFailed ? "vector" : "light"} className={full ? "fixed inset-0 z-[1000] bg-white p-2 pt-[max(0.5rem,env(safe-area-inset-top))]" : "relative h-full"}>
      {webgl && !vectorFailed ? <RouteUpMap {...mapProps} me={me} styleUrl={VECTOR_STYLE} onFail={() => setVectorFailed(true)} /> : <LeafletRideMap {...mapProps} me={me} />}
      {full ? (
        <button
          type="button"
          onClick={() => setFull(false)}
          className="absolute bottom-6 left-1/2 z-[1001] h-12 -translate-x-1/2 rounded-full bg-[#7044f5] px-6 text-sm font-semibold text-white shadow-lg"
        >
          ✕ Map ছোট করুন
        </button>
      ) : (
        <button type="button" onClick={() => setFull(true)} aria-label="Open the full map" className="absolute inset-0 z-[600] rounded-[28px]">
          <span className="absolute bottom-3 right-3 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#7044f5] shadow">⤢ পুরো map</span>
        </button>
      )}
    </div>
  );
}
