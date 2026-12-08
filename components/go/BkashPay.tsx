"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { formatTaka, goErrorMessage } from "@/lib/go";
import { createClient } from "@/lib/supabase/client";

type BkashInfo = { bkash_number: string | null; payment_status: "unpaid" | "claimed" | "confirmed"; bkash_trx_id: string | null };

/**
 * bKash payment on a ride. The passenger sends the fare to the rider's own personal bKash and enters
 * the TrxID; the rider confirms it arrived. SheRides never touches the money.
 */
export function BkashPay({ rideId, fare, isRider, refreshKey }: { rideId: string; fare: number; isRider: boolean; refreshKey: string }) {
  const [info, setInfo] = useState<BkashInfo | null>(null);
  const [trx, setTrx] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) return;
    const { data } = await supabase.rpc("go_ride_bkash", { p_ride_id: rideId });
    setInfo(((data ?? []) as BkashInfo[])[0] ?? null);
  }, [rideId]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(poll);
  }, [load, refreshKey]);

  async function run(fn: string, args: Record<string, unknown>) {
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) setMessage(goErrorMessage(error));
    else setTrx("");
    await load();
  }

  async function copyNumber() {
    if (!info?.bkash_number) return;
    try {
      await navigator.clipboard.writeText(info.bkash_number);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* she can still read and type the number */
    }
  }

  if (!info) return null;
  const confirmed = info.payment_status === "confirmed";
  const claimed = info.payment_status === "claimed";

  return (
    <section className="card-surface p-3 flex flex-col gap-3" aria-label="bKash payment">
      <div className="flex items-center gap-2">
        <span className="sr-tile sr-tile-pink"><Icon name="account_balance_wallet" size={18} /></span>
        <p className="font-label-lg flex-1">bKash payment · {formatTaka(fare)}</p>
        {confirmed && <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">Paid ✓</span>}
        {claimed && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">Waiting for rider</span>}
      </div>

      {!isRider && !confirmed && (
        <>
          {info.bkash_number ? (
            <>
              <p className="font-body-sm text-secondary">1. In the bKash app, choose <strong>Send Money</strong> and send <strong>{formatTaka(fare)}</strong> to this number:</p>
              <button type="button" onClick={() => void copyNumber()} className="flex items-center justify-between rounded-2xl border border-[#e4d8ff] bg-[#f8f4ff] px-4 py-3 text-left">
                <span className="font-display-lg text-[26px] font-bold tracking-wider text-[#251b3a]">{info.bkash_number}</span>
                <span className="text-xs font-bold text-[#7044f5]">{copied ? "Copied ✓" : "Copy"}</span>
              </button>
              {!claimed && (
                <>
                  <p className="font-body-sm text-secondary">2. bKash shows a <strong>TrxID</strong> in the app and by SMS. Enter it below:</p>
                  <input
                    value={trx}
                    onChange={(e) => setTrx(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20))}
                    placeholder="TrxID, for example 9AB7C2D3EF"
                    aria-label="bKash TrxID"
                    className="h-12 w-full rounded-2xl border border-[#e4d8ff] bg-[#f8f4ff] px-4 text-sm uppercase tracking-wider"
                  />
                  <button type="button" disabled={busy || trx.length < 6} aria-busy={busy} onClick={() => void run("go_pay_bkash", { p_ride_id: rideId, p_trx: trx })} className="btn btn-primary w-full">
                    {busy ? "Sending…" : "I have sent the money"}
                  </button>
                </>
              )}
              {claimed && <p className="font-body-sm text-secondary">TrxID <strong>{info.bkash_trx_id}</strong> has been sent to the captain. She will check and confirm it.</p>}
            </>
          ) : (
            <p className="font-body-sm text-secondary">The captain has not added a bKash number yet. You can pay in cash instead.</p>
          )}
        </>
      )}

      {isRider && !confirmed && (
        <>
          {!claimed && <p className="font-body-sm text-secondary">The passenger will send {formatTaka(fare)} to your bKash number <strong>{info.bkash_number ?? "—"}</strong>. Their TrxID will appear here.</p>}
          {claimed && (
            <>
              <p className="font-body-sm text-secondary">TrxID from the passenger: <strong className="tracking-wider">{info.bkash_trx_id}</strong></p>
              <p className="font-body-sm text-secondary">Check that {formatTaka(fare)} reached your bKash, then confirm.</p>
              <button type="button" disabled={busy} aria-busy={busy} onClick={() => void run("go_confirm_bkash", { p_ride_id: rideId })} className="btn btn-primary w-full">
                {busy ? "Confirming…" : "I received the money"}
              </button>
            </>
          )}
        </>
      )}

      {confirmed && <p className="font-body-sm text-secondary">TrxID {info.bkash_trx_id} · the captain has confirmed the payment.</p>}
      {message && <p role="alert" className="font-body-sm text-error">{message}</p>}
    </section>
  );
}
