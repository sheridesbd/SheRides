"use client";

import { useState, type FormEvent } from "react";

async function start(body: Record<string, string>) {
  const res = await fetch("/api/auth/device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; needsName?: boolean; existing?: boolean };
}

/**
 * Captain: mobile + NID only. A known captain's account opens on this phone (also after reinstalling).
 * A new mobile asks for her name once, then she goes straight to the rider form.
 */
export function RiderStart() {
  const [phone, setPhone] = useState("");
  const [nid, setNid] = useState("");
  const [name, setName] = useState("");
  const [askName, setAskName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await start({ kind: "rider", phone, nid, name: askName ? name : "" });
    setBusy(false);
    if (result.needsName) {
      setAskName(true);
      return;
    }
    if (!result.ok) {
      setError(result.error ?? "আবার চেষ্টা করুন।");
      return;
    }
    window.location.assign(result.existing ? "/?flow=partner" : `/?flow=partner&step=apply&nid=${encodeURIComponent(nid)}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <h1 className="text-2xl font-bold">Become a Partner</h1>
      <p className="text-sm text-[#5e5276]">
        আপনার মোবাইল নম্বর আর NID দিন। আগে আবেদন করে থাকলে আপনার account খুলে যাবে, আর কিছু দিতে হবে না।
      </p>
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" disabled={askName} />
      <input className={field} value={nid} onChange={(e) => setNid(e.target.value.replace(/\D/g, "").slice(0, 17))} inputMode="numeric" placeholder="NID নম্বর" aria-label="NID number" disabled={askName} />
      {askName && (
        <>
          <p className="text-sm font-semibold text-[#7044f5]">নতুন rider! আপনার নাম দিন, তারপর আবেদনের form আসবে।</p>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="পুরো নাম (NID অনুযায়ী)" aria-label="Full name" />
        </>
      )}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">
        {busy ? "অপেক্ষা করুন…" : askName ? "পরের ধাপ" : "এগিয়ে যান"}
      </button>
    </form>
  );
}
