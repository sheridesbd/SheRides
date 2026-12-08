"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type * as Leaflet from "leaflet";
import { Icon } from "@/components/ui/Icon";
import { reversePlace, searchPlaces, type GoPlace } from "@/lib/go";
import { pickupLocationFallback, requestRiderLocation } from "@/lib/geolocation";
import { DHAKA, loadLeaflet, tileLayer, type MapLayer } from "./leaflet-loader";

/**
 * Full-screen "choose on map". Rendered into <body> so it always covers the whole screen
 * (cards with blur effects would otherwise trap it in a small box).
 */
export function MapPicker({ start, title, onPick, onClose }: { start: GoPlace | null; title: string; onPick: (place: GoPlace) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const libRef = useRef<typeof Leaflet | null>(null);
  const tilesRef = useRef<Leaflet.Layer | null>(null);
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);
  const [layer, setLayer] = useState<MapLayer>("street");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GoPlace[]>([]);
  const [centerLabel, setCenterLabel] = useState<string>("");
  const meRef = useRef<{ dot: Leaflet.CircleMarker; ring: Leaflet.Circle } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locNote, setLocNote] = useState<string | null>(null);
  const labelGen = useRef(0);

  function drawMe(pos: GeolocationPosition, move: boolean) {
    const L = libRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
    meRef.current?.dot.remove();
    meRef.current?.ring.remove();
    const ring = L.circle(ll, { radius: Math.min(pos.coords.accuracy || 50, 500), color: "#7044f5", weight: 1, fillColor: "#7044f5", fillOpacity: 0.12, interactive: false }).addTo(map);
    const dot = L.circleMarker(ll, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#2f6bff", fillOpacity: 1, interactive: false }).addTo(map);
    meRef.current = { dot, ring };
    if (move) map.flyTo(ll, pos.coords.accuracy > 200 ? 15 : 17);
  }

  /** Marks the phone's real position and, when asked, moves the map there. */
  async function showMe(move: boolean) {
    setLocating(true);
    setLocNote(null);
    try {
      const pos = await requestRiderLocation({ onRefine: (next) => drawMe(next, false) });
      drawMe(pos, move);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      setLocNote(pickupLocationFallback(err));
    } finally {
      setLocating(false);
    }
  }

  useEffect(() => {
    setMounted(true);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    void loadLeaflet().then((L) => {
      if (cancelled || !box.current) return;
      libRef.current = L;
      const c = start ?? DHAKA;
      const map = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([c.lat, c.lng], start ? 17 : 13);
      map.attributionControl.setPrefix(false);
      L.control.zoom({ position: "bottomright" }).addTo(map);
      let timer: number | undefined;
      map.on("moveend", () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const { lat, lng } = map.getCenter();
          const gen = ++labelGen.current;
          void reversePlace(lat, lng).then((name) => {
            if (gen === labelGen.current) setCenterLabel(name);
          });
        }, 350);
      });
      mapRef.current = map;
      setReady(true);
      void showMe(!start);
      window.setTimeout(() => map.invalidateSize(), 50);
      map.fire("moveend");
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // showMe is read once, after the map exists. Re-running this effect would rebuild the map.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, start]);

  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!L || !map || !ready) return;
    let cancelled = false;
    // Plain picture tiles load fast on any phone; the heavy vector style is not needed to drop a pin.
    if (!cancelled) {
      tilesRef.current?.remove();
      tilesRef.current = tileLayer(L, layer).addTo(map);
    }
    return () => {
      cancelled = true;
    };
  }, [layer, ready]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const c = mapRef.current?.getCenter();
      void searchPlaces(query, controller.signal, c ? { lat: c.lat, lng: c.lng } : null).then(setResults).catch(() => undefined);
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function confirm() {
    const map = mapRef.current;
    if (!map) return;
    const { lat, lng } = map.getCenter();
    onPick({
      label: centerLabel || `আপনার অবস্থান (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
      lat,
      lng,
    });
  }

  function locateMe() {
    void showMe(true);
  }

  if (!mounted) return null;
  return createPortal(
    <div className="sr-mappicker admin-app" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sr-mappicker-top">
        <button type="button" onClick={onClose} className="sr-mappicker-icon" aria-label="Close map">
          <Icon name="arrow_back" />
        </button>
        <div className="relative min-w-0 flex-1">
          <div className="flex items-center gap-2 rounded-full bg-[#f3eeff] px-4">
            <Icon name="search" size={20} className="text-[#7044f5]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="জায়গা বা রাস্তা খুঁজুন"
              aria-label="Search on map"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm text-[#251b3a] outline-none placeholder:text-[#8a7d9e]"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear"><Icon name="close" size={18} className="text-[#5e5276]" /></button>
            )}
          </div>
          {results.length > 0 && (
            <ul className="sr-mappicker-results">
              {results.map((place) => (
                <li key={`${place.lat},${place.lng}`}>
                  <button
                    type="button"
                    onClick={() => {
                      mapRef.current?.flyTo([place.lat, place.lng], 18);
                      setQuery("");
                      setResults([]);
                    }}
                    className="flex w-full items-start gap-2 px-4 py-3 text-left text-sm hover:bg-[#f3eeff]"
                  >
                    <Icon name="location_on" size={18} className="mt-0.5 text-[#7044f5]" />
                    <span>{place.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="relative flex-1">
        <div ref={box} className="absolute inset-0" />
        {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-[#5e5276]">Map লোড হচ্ছে…</p>}
        <span className="sr-pin sr-pin-drop sr-pin-center pointer-events-none" aria-hidden="true"><span /></span>
        <div className="absolute left-3 top-3 z-[500] flex flex-col gap-2">
          <button type="button" onClick={locateMe} className="sr-map-chip">
            <Icon name="my_location" size={18} /> {locating ? "খুঁজছি…" : "আমার লোকেশন"}
          </button>
          <div className="sr-map-chip p-1">
            {(["street", "satellite"] as MapLayer[]).map((l) => (
              <button key={l} type="button" onClick={() => setLayer(l)} className={`rounded-full px-3 py-1 text-xs font-bold ${layer === l ? "bg-[#7044f5] text-white" : "text-[#4a2e8a]"}`}>
                {l === "street" ? "Map" : "Satellite"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="sr-mappicker-bottom">
        <p className="mb-1 flex items-center justify-center gap-1.5 text-center text-sm font-semibold text-[#251b3a]">
          <Icon name="location_on" size={18} className="text-[#7244f2]" />
          <span className="truncate">{centerLabel || "ম্যাপ সরিয়ে পিনটা ঠিক জায়গায় আনুন"}</span>
        </p>
        {locNote && <p className="mb-2 text-center text-xs font-semibold text-[#b3261e]">{locNote}</p>}
        <p className="mb-3 text-center text-xs text-[#5e5276]">ম্যাপ টেনে পিনটা গেটের ঠিক উপর আনুন · জুম করতে দুই আঙুল</p>
        <button type="button" disabled={!ready} onClick={confirm} className="btn btn-primary h-14 w-full text-lg">
          এই জায়গা বেছে নিন
        </button>
      </div>
    </div>,
    document.body,
  );
}
