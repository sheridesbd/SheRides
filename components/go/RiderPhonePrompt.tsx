"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";

/** Shown only to a signed-in rider whose account has no mobile number yet (old email accounts). Just the number, nothing else. */
export function RiderPhonePrompt() {
  const { user } = useAuth();
  const [missing, setMissing] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    if (!user || !supabase) return;
    let gone = false;
    void supabase.from("member_phones").select("phone").eq("user_id", user.id).maybeSingle().then(({ data, error: failure }) => {
      if (!gone && !failure && !data) setMissing(true);
    });
    return () => { gone = true; };
  }, [user]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
    const result = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "আবার চেষ্টা করুন।");
      return;
    }
    setMissing(false);
  }

  if (!missing) return null;
  return (
    <form onSubmit={submit} className="card-surface flex flex-col gap-3 p-5" noValidate aria-label="Add mobile number">
      <p className="font-label-lg">আপনার মোবাইল নম্বর যোগ করুন</p>
      <p className="font-body-sm text-secondary">শুধু নম্বরটা দিন। এতে নতুন ফোনে আবার ঢুকতে সুবিধা হবে।</p>
      <input className="h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" aria-label="Mobile number" />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "অপেক্ষা করুন…" : "সেভ করুন"}</button>
    </form>
  );
}
