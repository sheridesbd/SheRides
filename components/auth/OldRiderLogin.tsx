"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth-context";
import { isEmailIdentifier } from "@/lib/phone";

/**
 * Riders who already had a SheRides account (before the move) sign in with the email and password they used then.
 * The password goes straight to Supabase Auth from the browser, never through our own server.
 * After login the rider dashboard opens through her Auth user id: her approved application is found by that id,
 * so she is never asked for NID or a new application again.
 */
export function OldRiderLogin() {
  const { signIn } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]";

  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    setError(null);
    if (!isEmailIdentifier(email)) {
      setError("সঠিক email দিন।");
      return;
    }
    if (!password) {
      setError("Password দিন।");
      return;
    }
    setBusy(true);
    const failure = await signIn(email.trim(), password);
    setBusy(false);
    if (failure) {
      setError(/too many/i.test(failure) ? "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" : "Email বা password মেলেনি।");
      return;
    }
    setPassword("");
    // The session is set: the partner screen now finds her application by her Auth user id.
    router.replace("/?flow=partner");
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 text-center text-sm font-semibold text-[#7044f5] underline">
        আগে SheRides-এ account ছিল? Email দিয়ে ঢুকুন
      </button>
    );
  }

  return (
    <div className="mt-2 flex flex-col gap-3 rounded-xl border border-[#e4d8ff] bg-[#f7f2ff] p-4" role="group" aria-label="Old rider login">
      <p className="text-sm font-semibold text-[#2f2347]">পুরোনো rider login</p>
      <p className="text-xs text-[#5e5276]">আগে যে email আর password দিয়ে ঢুকতেন সেটাই দিন। Approve হয়ে থাকলে NID বা নতুন আবেদন লাগবে না।</p>
      <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="Email" aria-label="Email" />
      <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" aria-label="Password" onKeyDown={(e) => { if (e.key === "Enter") void submit(e as unknown as FormEvent); }} />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="button" disabled={busy} onClick={(e) => void submit(e as unknown as FormEvent)} className="public-action public-light disabled:opacity-60">
        {busy ? "অপেক্ষা করুন…" : "Login"}
      </button>
    </div>
  );
}
