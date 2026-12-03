"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";

const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-base text-[#2f2347]";
const validPhone = (p: string) => /^(\+?88)?01\d{9}$/.test(p.replace(/[\s-]/g, ""));

async function member(action: "check" | "forgot", phone: string): Promise<{ exists?: boolean; ok?: boolean; error?: string }> {
  try {
    const res = await fetch("/api/member", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, phone }) });
    return ((await res.json().catch(() => null)) as { exists?: boolean; ok?: boolean; error?: string } | null) ?? { error: "আবার চেষ্টা করুন।" };
  } catch {
    return { error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।" };
  }
}

/**
 * Uber-style single door: mobile number first.
 * Number already has an account → password (with "forgot"). New number → the application form, with the number filled in.
 * One mobile number can never become two accounts.
 */
export function MemberGate({ title, children }: { title: string; children: (phone: string) => ReactNode }) {
  const { signIn } = useAuth();
  const [step, setStep] = useState<"phone" | "password" | "new">("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotSent, setForgotSent] = useState(false);

  async function next(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!validPhone(phone)) return setError("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।");
    setBusy(true);
    const out = await member("check", phone);
    setBusy(false);
    if (out.error) return setError(out.error);
    setStep(out.exists ? "password" : "new");
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!password) return setError("Password দিন।");
    setBusy(true);
    const failed = await signIn(phone, password);
    setPassword("");
    if (failed) {
      setBusy(false);
      return setError(/invalid login credentials/i.test(failed) ? "Password মিলছে না। ভুলে গেলে নিচের \"Password ভুলে গেছি\" চাপুন।" : failed);
    }
    window.location.replace("/");
  }

  async function forgot() {
    setError(null);
    setBusy(true);
    const out = await member("forgot", phone);
    setBusy(false);
    if (out.error) return setError(out.error);
    setForgotSent(true);
  }

  if (step === "new") return <>{children(phone)}</>;

  if (step === "password") {
    return (
      <form onSubmit={login} className="flex flex-col gap-4" noValidate>
        <h1 className="text-2xl font-bold">আবার স্বাগতম</h1>
        <p className="text-sm text-[#5e5276]">
          {phone} নম্বরে আপনার SheRides account আছে। Password দিয়ে ঢুকুন।
        </p>
        <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus placeholder="Password" aria-label="Password" />
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "ঢুকছে…" : "ঢুকুন"}</button>
        {forgotSent ? (
          <p role="status" className="rounded-xl bg-[#e3faf6] p-3 text-sm text-[#0a3f3a]">
            Request পাঠানো হয়েছে। SheRides admin আপনার WhatsApp-এ ({phone}) একটা link পাঠাবে। Link-এ tap করলেই ঢুকে যাবেন, তারপর ভেতর থেকে নতুন password সেট করে নিন।
          </p>
        ) : (
          <button type="button" disabled={busy} onClick={() => void forgot()} className="self-start text-sm font-semibold text-[#7044f5]">
            Password ভুলে গেছি / কখনো সেট করিনি
          </button>
        )}
        <button type="button" onClick={() => { setStep("phone"); setError(null); setForgotSent(false); }} className="self-start text-sm text-[#5e5276]">
          অন্য নম্বর দিন
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={next} className="flex flex-col gap-4" noValidate>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-sm text-[#5e5276]">আপনার মোবাইল নম্বর দিন।</p>
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" autoFocus placeholder="মোবাইল নম্বর (01XXXXXXXXX)" aria-label="Mobile number" />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-mint disabled:opacity-60">{busy ? "দেখছি…" : "পরের ধাপ"}</button>
    </form>
  );
}

/** Signed-in member sets or changes her own password, like Uber's account settings. */
export function PasswordCard() {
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
    setMsg({ ok: true, text: "Password সেট হয়েছে। নতুন phone-এ মোবাইল নম্বর + এই password দিয়ে ঢুকতে পারবেন।" });
  }

  return (
    <section className="card-surface flex flex-col gap-3 p-5" aria-label="My password">
      <div className="flex items-start gap-3">
        <Icon name="lock_reset" />
        <div>
          <p className="font-label-lg">আমার password</p>
          <p className="font-body-sm text-secondary">Password সেট করে রাখলে phone বদলালে বা app মুছে গেলেও মোবাইল নম্বর + password দিয়ে আবার ঢুকতে পারবেন।</p>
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
