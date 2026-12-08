"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useLocale, type CopyKey } from "@/lib/locale";

const PRAISE = ["rate.safe", "rate.smooth", "rate.helmet", "rate.polite", "rate.ontime"] as const;

type Captain = {
  name: string;
  bike: string;
  plate: string;
  rating: string;
  rides: string;
};

/** In-transit layout. Speed, helmet vision, and guardian names are not stored, so they stay labeled as missing. */
export function LiveRideBoard({
  pickup,
  drop,
  fleet,
  captain,
  positionLabel,
}: {
  pickup: string;
  drop: string | null;
  fleet: string | null;
  captain: Captain | null;
  positionLabel: string | null;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-[28px] border border-white/10 bg-[#121217] p-4 text-[#e4e1e9]">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ffb95f]">Active ride · in transit</p>
        <span className="rounded-full bg-[#ffb95f]/15 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">Protected journey</span>
      </div>
      <div className="grid gap-2 text-sm">
        <p><span className="block text-[10px] font-bold uppercase tracking-wider text-[#ddb7ff]">Pickup</span>{pickup}</p>
        <p><span className="block text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">Destination</span>{drop ?? "No destination on this ride"}</p>
      </div>
      <div className="rounded-2xl bg-[#1f1f24] p-3">
        <p className="text-sm font-semibold">Live telematics</p>
        <p className="mt-1 text-sm text-white/70">{positionLabel ?? "The captain's phone has not shared a position yet."}</p>
        <p className="mt-2 text-xs text-white/45">Speed is not recorded yet. A km/h figure here would be invented, so it is left blank.</p>
        {fleet && <p className="mt-2 text-xs text-white/70">{fleet}</p>}
      </div>
      <div className="rounded-2xl bg-[#1f1f24] p-3">
        <p className="text-sm font-semibold">Helmet</p>
        <p className="mt-1 text-sm text-white/70">Helmet status is not recorded on this ride. This is not a computer-vision check and not a verified pass.</p>
      </div>
      <div className="rounded-2xl bg-[#1f1f24] p-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Captain</p>
        {captain ? (
          <>
            <p className="text-lg font-bold">{captain.name}</p>
            <p className="text-sm text-white/70">{captain.bike} · {captain.plate}</p>
            <p className="text-sm text-white/60">{captain.rating} · {captain.rides}</p>
          </>
        ) : (
          <p className="text-sm text-white/70">No captain is assigned yet. A name shown here would not be a verified person.</p>
        )}
      </div>
      <div className="rounded-2xl border border-[#ffb95f]/25 bg-[#1a1a24] p-3">
        <p className="text-sm font-semibold">Sanctuary protocol</p>
        <p className="mt-1 text-sm text-white/70">Use in-app chat on this page, and share the trip link with someone you trust. Family names are not stored on this ride.</p>
      </div>
    </section>
  );
}

export function RideRating({
  personName,
  busy,
  onSubmit,
}: {
  personName: string;
  busy: boolean;
  onSubmit: (stars: number, feedback: string) => void;
}) {
  const { t } = useLocale();
  const [stars, setStars] = useState(0);
  const [praise, setPraise] = useState<CopyKey[]>([]);
  const [message, setMessage] = useState("");

  function submit() {
    const lines = [praise.map((key) => t(key)).join(", "), message.trim()].filter(Boolean);
    onSubmit(stars, lines.join("\n").slice(0, 500));
  }

  return (
    <section className="card-surface flex flex-col gap-3 p-4" aria-label={t("rate.title").replace("{name}", personName)}>
      <h2 className="text-lg font-bold leading-snug">{t("rate.title").replace("{name}", personName)}</h2>
      <div className="flex gap-1" role="group" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => setStars(n)} aria-label={`${n} stars`} className="grid h-11 w-11 place-items-center">
            <Icon name="star" filled={n <= stars} className={`text-[30px] ${n <= stars ? "text-[#ffb95f]" : "text-[#c4b6de]"}`} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {PRAISE.map((key) => {
          const selected = praise.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => setPraise((current) => (current.includes(key) ? current.filter((value) => value !== key) : [...current, key]))}
              className={`min-h-11 rounded-full px-3 text-sm font-semibold ${selected ? "bg-[#7044f5] text-white" : "border border-[#c9b6f7]"}`}
            >
              {t(key)}
            </button>
          );
        })}
      </div>
      <textarea
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        maxLength={300}
        rows={2}
        placeholder={t("rate.comment")}
        aria-label={t("rate.comment")}
        className="w-full rounded-2xl border border-[#c9b6f7] bg-transparent px-4 py-3 text-sm"
      />
      <button type="button" disabled={busy || !stars} onClick={submit} className="btn btn-primary h-12 w-full">
        {t("rate.submit")}
      </button>
    </section>
  );
}
