"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";

const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-base text-[#2f2347]";

function banglaError(message: string) {
  if (/invalid login credentials/i.test(message)) return "মোবাইল নম্বর বা password মিলছে না।";
  if (/too many/i.test(message)) return "অনেকবার চেষ্টা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।";
  return message;
}

/** Back into an existing account: mobile number + the password she set in the app. */
export function MemberLogin() {
  const { signIn } = useAuth();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^(\+?88)?01\d{9}$/.test(phone.replace(/[\s-]/g, ""))) return setError("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।");
    if (!password) return setError("Password দিন।");
    setBusy(true);
    const failed = await signIn(phone, password);
    setPassword("");
    if (failed) {
      setBusy(false);
      return setError(banglaError(failed));
    }
    window.location.replace("/");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <h1 className="text-2xl font-bold">Login</h1>
      <p className="text-sm text-[#5e5276]">আগে থেকে SheRides account থাকলে মোবাইল নম্বর আর password দিয়ে ঢুকুন।</p>
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="username" placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" />
      <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" aria-label="Password" />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "ঢুকছে…" : "Login"}</button>
      <button type="button" onClick={() => setForgot((v) => !v)} className="self-start text-sm font-semibold text-[#7044f5]">
        Password ভুলে গেছেন / কখনো সেট করেননি?
      </button>
      {forgot && (
        <p className="rounded-xl bg-[#f3ecff] p-3 text-sm text-[#2f2347]">
          SheRides admin-কে আপনার নাম আর মোবাইল নম্বর জানান। Admin আপনাকে WhatsApp-এ একটা login link পাঠাবে, সেটায় tap করলেই আপনার account-এ ঢুকে যাবেন। তারপর Rider Mode-এর নিচে &quot;আমার password&quot; থেকে নতুন password সেট করে নিন।
        </p>
      )}
      <p className="text-sm text-[#5e5276]">
        নতুন? <Link href="/?flow=partner" className="font-semibold text-[#7044f5]">Partner হোন</Link> বা <Link href="/?flow=ride" className="font-semibold text-[#7044f5]">Ride নিন</Link>
      </p>
    </form>
  );
}

/** Signed-in member sets or changes her own password, so she can log in again on any phone. */
export function PasswordCard({ mobile }: { mobile?: string | null }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setMsg(null);
    if (password.length < 6) return setMsg({ ok: false, text: "কমপক্ষে ৬ অক্ষর দিন।" });
    if (password !== confirm) return setMsg({ ok: false, text: "দুটো password মিলছে না।" });
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    setPassword("");
    setConfirm("");
    if (error) return setMsg({ ok: false, text: error.message });
    setOpen(false);
    setMsg({ ok: true, text: `Password সেট হয়েছে। অন্য phone-এ Login: মোবাইল নম্বর${mobile ? ` ${mobile}` : ""} + এই password।` });
  }

  return (
    <section className="card-surface flex flex-col gap-3 p-5" aria-label="My password">
      <div className="flex items-start gap-3">
        <Icon name="lock_reset" />
        <div>
          <p className="font-label-lg">আমার password</p>
          <p className="font-body-sm text-secondary">Password সেট করে রাখলে নতুন phone বা app মুছে গেলেও মোবাইল নম্বর + password দিয়ে আবার ঢুকতে পারবেন।</p>
        </div>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[#137a4f]" : "text-error"}`}>{msg.text}</p>}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn btn-secondary self-start">
          Password সেট / বদলান
        </button>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-2">
          <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="নতুন password" aria-label="New password" />
          <input className={field} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="আবার লিখুন" aria-label="Confirm new password" />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn btn-primary flex-1 disabled:opacity-60">{busy ? "সেভ হচ্ছে…" : "Save"}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="btn btn-secondary">Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
