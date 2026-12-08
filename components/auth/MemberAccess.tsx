"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { localBdPhone, memberPhoneError, normalizeBdPhone } from "@/lib/phone";
import { createClient } from "@/lib/supabase/client";

const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-base text-[#2f2347]";

export async function enterWithPhone(phone: string): Promise<{ exists?: boolean; signedIn?: boolean; error?: string }> {
  try {
    const res = await fetch("/api/member", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enter", phone }),
    });
    const data = (await res.json().catch(() => null)) as { exists?: boolean; signedIn?: boolean; error?: string } | null;
    if (!data) return { error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন। / Could not connect. Check your internet and try again." };
    if (!res.ok && !data.error) return { error: "আবার চেষ্টা করুন। / Please try again." };
    return data;
  } catch {
    return { error: "সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন। / Could not connect. Check your internet and try again." };
  }
}

/**
 * One door: the registered mobile number.
 * A known number opens that account on this phone. A new number continues into signup with the number filled in.
 * 01XXXXXXXXX, +8801… and 8801… are the same number. One number never becomes two accounts.
 */
export function MemberGate({ title, children }: { title: string; children: (phone: string, changeNumber: () => void) => ReactNode }) {
  const [step, setStep] = useState<"phone" | "new">("phone");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  async function next(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setTouched(true);
    const problem = memberPhoneError(phone);
    setError(problem);
    if (problem) return;
    setBusy(true);
    const out = await enterWithPhone(phone);
    if (out.signedIn) {
      window.location.replace("/");
      return;
    }
    setBusy(false);
    if (out.error) return setError(out.error);
    const canonical = normalizeBdPhone(phone);
    setPhone(canonical ? localBdPhone(canonical) : phone.trim());
    setStep("new");
  }

  if (step === "new") {
    return <>{children(phone, () => { setStep("phone"); setError(null); setTouched(false); })}</>;
  }

  const shown = touched ? error : null;
  return (
    <form onSubmit={next} className="flex flex-col gap-4" noValidate>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-sm text-[#5e5276]">
        আপনার মোবাইল নম্বর দিন। নম্বর থাকলে account সাথে সাথে খুলে যাবে। নতুন নম্বর হলে আবেদন শুরু হবে।
        <span className="mt-1 block">Enter your mobile number. An existing number opens your account. A new number starts signup.</span>
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor="member-phone" className="text-sm font-semibold text-[#2f2347]">
          মোবাইল নম্বর <span className="font-medium text-[#5e5276]">/ Mobile number</span>
        </label>
        <input
          id="member-phone"
          className={field}
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            if (touched) setError(memberPhoneError(e.target.value));
          }}
          onBlur={() => {
            setTouched(true);
            setError(memberPhoneError(phone));
          }}
          inputMode="tel"
          autoComplete="tel"
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint="go"
          autoFocus
          placeholder="01XXXXXXXXX"
          aria-label="Mobile number"
          aria-invalid={Boolean(shown)}
          aria-describedby={shown ? "member-phone-error" : undefined}
        />
        {shown ? <p id="member-phone-error" role="alert" className="text-sm text-error">{shown}</p> : null}
      </div>
      <button type="submit" disabled={busy} className="public-action public-mint w-full disabled:opacity-60">
        {busy ? "খুলছে…" : "চালিয়ে যান / Continue"}
      </button>
    </form>
  );
}

/** Signed-in member sets or changes her own password. `compact` is the profile control. */
export function PasswordCard({ compact = false }: { compact?: boolean }) {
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
    setMsg({ ok: true, text: "Password সেট হয়েছে। এই ফোনে মোবাইল নম্বর দিলেই আবার ঢুকতে পারবেন।" });
  }

  if (compact && !open) {
    return (
      <button type="button" onClick={() => { setMsg(null); setOpen(true); }} className="btn btn-secondary h-11 px-4 text-sm" id="password">
        <Icon name="lock_reset" size={18} /> Password সেট / বদলান
      </button>
    );
  }

  return (
    <section className={`card-surface flex flex-col gap-3 ${compact ? "p-3" : "p-5"}`} aria-label="My password" id="password">
      {!compact && (
      <div className="flex items-start gap-3">
        <Icon name="lock_reset" />
        <div>
          <p className="font-label-lg">আমার password</p>
          <p className="font-body-sm text-secondary">মোবাইল নম্বর দিলেই এই ফোনে account খুলে থাকে। চাইলে password-ও সেট করে রাখতে পারেন।</p>
        </div>
      </div>
      )}
      {compact && <p className="text-sm font-semibold">Password সেট / বদলান</p>}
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
