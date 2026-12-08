"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { pickupLocationFallback, requestRiderLocation } from "@/lib/geolocation";
import { geocodeAddress, reversePlace, searchPlaces, type GoPlace } from "@/lib/go";
import { MapPicker } from "./MapPicker";

function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = (a.lat - b.lat) * 111_320;
  const dLng = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

type Props = {
  label: string;
  icon: string;
  value: GoPlace | null;
  onChange: (place: GoPlace | null) => void;
  allowCurrentLocation?: boolean;
  /** Read GPS once when the field is still empty. */
  autoLocate?: boolean;
  placeholder?: string;
  /** Search results near this point come first (usually the pickup). */
  near?: GoPlace | null;
  /** Show "Choose on map". */
  allowMapPick?: boolean;
  /** The text currently in the box, including a name that has not been picked yet. */
  onDraft?: (text: string) => void;
};

export function PlaceInput({ label, icon, value, onChange, allowCurrentLocation, autoLocate, placeholder, near, allowMapPick = true, onDraft }: Props) {
  const [text, setText] = useState(value?.label ?? "");
  const [results, setResults] = useState<GoPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const located = useRef(false);
  const skipSearch = useRef(false);
  const picked = useRef(Boolean(value));
  const listRef = useRef<HTMLUListElement>(null);
  const followGps = useRef(false);
  const point = useRef<{ lat: number; lng: number } | null>(null);
  const address = useRef("");

  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }
    if (value && value.label === text) return;
    if (text.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);
      void searchPlaces(text, controller.signal, near)
        .then((rows) => {
          setResults(rows);
          setOpen(true);
          setSearching(false);
          window.setTimeout(() => listRef.current?.scrollIntoView({ block: "nearest" }), 50);
        })
        .catch((err) => {
          if ((err as Error)?.name !== "AbortError") {
            setResults([]);
            setOpen(true);
            setSearching(false);
          }
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [text, value, near]);

  useEffect(() => {
    if (!autoLocate || located.current || value) return;
    located.current = true;
    const controller = new AbortController();
    void fillMyLocation(controller.signal);
    return () => controller.abort();
    // One GPS read when the empty pickup field appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLocate]);

  function applyPlace(place: GoPlace) {
    picked.current = true;
    followGps.current = false;
    skipSearch.current = true;
    setText(place.label);
    onDraft?.(place.label);
    onChange(place);
    setOpen(false);
  }

  async function commitTyped() {
    const q = text.trim();
    if (picked.current || q.length < 2) return;
    const known = results[0];
    if (known) {
      applyPlace(known);
      return;
    }
    setSearching(true);
    try {
      const place = await geocodeAddress(q, near);
      if (place && !picked.current) applyPlace(place);
    } finally {
      setSearching(false);
    }
  }

  function showFix(position: GeolocationPosition) {
    if (!followGps.current) return;
    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const next = { lat, lng };
    const shifted = !point.current || metersBetween(point.current, next) > 30;
    point.current = next;
    const shown = address.current || "আপনার অবস্থান";
    picked.current = true;
    skipSearch.current = true;
    setText(shown);
    onDraft?.(shown);
    onChange({ label: shown, lat, lng });
    setOpen(false);
    setNote(null);
    setBusy(false);
    if (!shifted) return;
    void reversePlace(lat, lng).then((name) => {
      if (!followGps.current || !point.current || metersBetween(point.current, next) > 40) return;
      address.current = name;
      skipSearch.current = true;
      setText(name);
      onDraft?.(name);
      onChange({ label: name, lat: point.current.lat, lng: point.current.lng });
    });
  }

  async function fillMyLocation(signal?: AbortSignal) {
    setBusy(true);
    setNote(null);
    followGps.current = true;
    try {
      const position = await requestRiderLocation({
        signal,
        onRefine: (next) => showFix(next),
      });
      showFix(position);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      if (!point.current) setNote(pickupLocationFallback(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <span className="mb-1.5 block text-sm font-semibold text-[#5e5276]">{label}</span>
      <div className="flex items-center gap-2 rounded-full border border-[#e4d8ff] bg-[#f8f4ff] px-3 focus-within:border-[#9466f6] focus-within:ring-2 focus-within:ring-[#9466f6]/30">
        <Icon name={icon} className="text-[#7044f5]" />
        <input
          value={text}
          onChange={(event) => {
            picked.current = false;
            followGps.current = false;
            address.current = "";
            point.current = null;
            setText(event.target.value);
            onDraft?.(event.target.value);
            if (value) onChange(null);
          }}
          onBlur={() => {
            window.setTimeout(() => {
              if (!picked.current) void commitTyped();
            }, 200);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            void commitTyped();
          }}
          onFocus={() => results.length && setOpen(true)}
          placeholder={busy ? "লোকেশন খোঁজা হচ্ছে…" : placeholder ?? "Type an area, road or place"}
          className="min-w-0 flex-1 bg-transparent py-3 text-sm text-[#251b3a] placeholder:text-[#8a7d9e] focus:outline-none"
          enterKeyHint="search"
          autoComplete="off"
        />
        {searching && !value ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#c9b6f7] border-t-[#7044f5]" aria-label="Searching" /> : null}
        {value ? <Icon name="check_circle" filled className="text-[#24afa2]" size={20} /> : null}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {allowCurrentLocation && (
          <button
            type="button"
            onClick={() => void fillMyLocation()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#7044f5] disabled:opacity-60"
          >
            <Icon name="my_location" size={18} />
            {busy ? "খুঁজছি…" : "Use my current location"}
          </button>
        )}
        {allowMapPick && (
          <button type="button" onClick={() => setMapOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#7044f5]">
            <Icon name="location_on" size={18} /> ম্যাপে বেছে নিন
          </button>
        )}
      </div>
      {mapOpen && (
        <MapPicker
          title={label}
          start={value ?? near ?? null}
          onClose={() => setMapOpen(false)}
          onPick={(place) => {
            setMapOpen(false);
            applyPlace(place);
          }}
        />
      )}
      {note && <p className="mt-1 font-body-sm text-error">{note}</p>}
      {open && results.length > 0 && !value && (
        <ul ref={listRef} className="relative z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-2xl border border-[#e4d8ff] bg-white text-[#251b3a] shadow-lg">
          {results.map((place) => (
            <li key={`${place.lat},${place.lng}`}>
              <button
                type="button"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => applyPlace(place)}
                className="flex min-h-11 w-full items-start gap-2 px-4 py-3 text-left text-sm hover:bg-[#f3eeff]"
              >
                <Icon name="location_on" size={18} className="text-accent-magenta mt-0.5" />
                <span>{place.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && !searching && text.trim().length >= 2 && results.length === 0 && !value && (
        <p className="mt-1 font-body-sm text-tertiary">মিলছে না — কাছের কোনো landmark বা রাস্তার নাম লিখুন, অথবা <b>ম্যাপে বেছে নিন</b>।</p>
      )}
    </div>
  );
}
