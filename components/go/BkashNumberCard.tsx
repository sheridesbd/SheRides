"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { goErrorMessage } from "@/lib/go";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth-context";

/** The rider's own personal bKash number, where passengers send bKash fares. */
export function BkashNumberCard() {
  const { user } = useAuth();
  const [saved, setSaved] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    if (!user || !supabase) {
      const t = setTimeout(() => setLoaded(true), 0);
      return () => clearTimeout(t);
    }
    void supabase.from("go_rider_state").select("bkash_number").eq("user_id", user.id).maybeSingle().then(({ data, error }) => {
      if (!error) setSaved((data as { bkash_number: string | null } | null)?.bkash_number ?? null);
      setLoaded(true);
    });
  }, [user]);

  async function save(next: string) {
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.rpc("go_set_bkash_number", { p_number: next });
    setBusy(false);
    if (error) {
      setMessage(goErrorMessage(error));
      return;
    }
    const digits = next.replace(/\D/g, "");
    setSaved(digits ? (digits.startsWith("880") ? `0${digits.slice(3)}` : digits) : null);
    setEditing(false);
    setValue("");
  }

  if (!loaded) return <div className="skeleton h-28" aria-label="Loading bKash card" />;
  const show = editing || !saved;

  return (
    <section className="card-surface p-5 flex flex-col gap-3" aria-label="My bKash number">
      <div className="flex items-center gap-2">
        <span className="sr-tile sr-tile-pink"><Icon name="account_balance_wallet" size={18} /></span>
        <div className="flex-1">
          <p className="font-label-lg">Amar personal bKash</p>
          <p className="font-body-sm text-secondary">Passenger bKash-e fare ei number-e pathabe. Shudhu ride-er passenger-i dekhbe.</p>
        </div>
      </div>
      {!show && (
        <div className="flex items-center justify-between rounded-2xl border border-[#e4d8ff] bg-[#f8f4ff] px-4 py-3">
          <span className="font-display-lg text-[22px] font-bold tracking-wider text-[#251b3a]">{saved}</span>
          <div className="flex gap-3 text-sm font-semibold text-[#7044f5]">
            <button type="button" onClick={() => { setEditing(true); setValue(saved ?? ""); }}>Change</button>
            <button type="button" disabled={busy} onClick={() => void save("")}>Remove</button>
          </div>
        </div>
      )}
      {show && (
        <>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d+]/g, "").slice(0, 14))}
            inputMode="tel"
            placeholder="01XXXXXXXXX"
            aria-label="bKash number"
            className="h-12 w-full rounded-2xl border border-[#e4d8ff] bg-[#f8f4ff] px-4 text-sm tracking-wider"
          />
          <button type="button" disabled={busy || value.replace(/\D/g, "").length < 11} aria-busy={busy} onClick={() => void save(value)} className="btn btn-primary w-full">
            {busy ? "Save hochhe…" : "Number save koro"}
          </button>
          {!saved && <p className="font-body-sm text-secondary">Number save na korle bKash ride accept kora jabe na. Cash ride-gulo normal-i accept korte parbe.</p>}
        </>
      )}
      {message && <p role="alert" className="font-body-sm text-error">{message}</p>}
    </section>
  );
}
