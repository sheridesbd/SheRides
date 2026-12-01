"use client";

import { useState, type FormEvent } from "react";
import { ReturningMemberLogin } from "./ReturningMemberLogin";

async function start(body: Record<string, string>) {
  const res = await fetch("/api/auth/device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; needsName?: boolean; existing?: boolean };
}

/**
 * Passenger, first time only: name + mobile, and for a new number one selfie so an admin can see she is a woman.
 * Reinstalled app: the same name + mobile opens her old account (no selfie again).
 */
function PassengerStart({ onLogin }: { onLogin: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [selfie, setSelfie] = useState<File | null>(null);
  const [askSelfie, setAskSelfie] = useState(false);
  // Set only when she herself says "I am new": until then a number that is not found never asks for a selfie.
  const [isNew, setIsNew] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [retry, setRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]";

  async function submit(event: FormEvent, newApplication = isNew) {
    event.preventDefault();
    setError(null);
    setRetry(false);
    if (askSelfie && !selfie) {
      setError("একটা selfie তুলুন।");
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set("name", name);
    form.set("phone", phone);
    if (newApplication) form.set("newApplication", "1");
    if (selfie) form.set("selfie", selfie);
    let result: { ok?: boolean; error?: string; needsSelfie?: boolean; notFound?: boolean; retry?: boolean } = {};
    try {
      const res = await fetch("/api/auth/device", { method: "POST", body: form });
      result = await res.json().catch(() => ({ retry: true, error: "সংযোগ হয়নি।" }));
      if (!res.ok && !result.error) result = { retry: true, error: "সংযোগ হয়নি।" };
    } catch {
      result = { retry: true, error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।" };
    }
    setBusy(false);
    if (result.notFound) {
      setNotFound(true);
      return;
    }
    if (result.needsSelfie) {
      setAskSelfie(true);
      return;
    }
    if (!result.ok) {
      setError(result.error ?? "আবার চেষ্টা করুন।");
      setRetry(Boolean(result.retry));
      return;
    }
    window.location.reload();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <h1 className="text-2xl font-bold">Take a Ride</h1>
      <p className="text-sm text-[#5e5276]">SheRides শুধু মেয়েদের জন্য। প্রথমবার একবারই নাম আর নম্বর দিন, এরপর আর কখনো লাগবে না।</p>
      <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" placeholder="আপনার নাম" aria-label="Your name" disabled={askSelfie} />
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" disabled={askSelfie} />
      {askSelfie && (
        <label className="flex cursor-pointer flex-col gap-2 rounded-xl border-2 border-dashed border-[#c9b6ff] bg-[#f7f2ff] p-4 text-center">
          <span className="text-sm font-semibold text-[#7044f5]">{selfie ? "✓ Selfie নেওয়া হয়েছে (বদলাতে আবার tap করুন)" : "📷 একটা selfie তুলুন"}</span>
          <span className="text-xs text-[#5e5276]">শুধু admin দেখবে, আপনি নারী কিনা নিশ্চিত হতে। Approve হলে ride book করতে পারবেন।</span>
          <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => setSelfie(e.target.files?.[0] ?? null)} />
        </label>
      )}
      {notFound && !askSelfie && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-[#e4d8ff] bg-[#f7f2ff] p-4">
          <p className="text-sm font-semibold text-[#2f2347]">এই নম্বরে কোনো account পাওয়া যায়নি।</p>
          <button type="button" className="public-action public-light" onClick={() => setNotFound(false)}>নম্বর ঠিক করুন</button>
          <button type="button" className="public-action public-light" onClick={onLogin}>পুরোনো account-এ email দিয়ে লগইন</button>
          <button type="button" className="public-action public-mint" onClick={(e) => { setIsNew(true); setNotFound(false); void submit(e as unknown as FormEvent, true); }}>আমি নতুন, আবেদন করব</button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      {retry && <button type="submit" disabled={busy} className="public-action public-light disabled:opacity-60">আবার চেষ্টা করুন</button>}
      {!notFound && !retry && (
        <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">
          {busy ? "অপেক্ষা করুন…" : askSelfie ? "পাঠান" : "এগিয়ে যান"}
        </button>
      )}
    </form>
  );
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

export function MemberStart({ flow }: { flow: "ride" | "partner" }) {
  const [choice, setChoice] = useState<"login" | "register" | null>(null);

  if (!choice) {
    return (
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold">{flow === "ride" ? "Take a Ride" : "Become a Partner"}</h1>
        <button type="button" className="public-action public-mint" onClick={() => setChoice("login")}>
          আগের অ্যাকাউন্টে লগইন
        </button>
        <button type="button" className="public-action public-light" onClick={() => setChoice("register")}>
          মোবাইল দিয়ে এগিয়ে যান
        </button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      {choice === "login" ? <ReturningMemberLogin flow={flow} /> : flow === "ride" ? <PassengerStart onLogin={() => setChoice("login")} /> : <RiderStart />}
      <button type="button" className="mt-1 text-sm font-semibold text-[#7044f5] underline"
        onClick={() => setChoice(choice === "login" ? "register" : "login")}>
        {choice === "login" ? "মোবাইল দিয়ে এগিয়ে যান" : "আগের অ্যাকাউন্টে লগইন"}
      </button>
    </section>
  );
}
