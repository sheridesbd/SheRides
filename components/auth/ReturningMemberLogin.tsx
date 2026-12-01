"use client";

import { useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth-context";
import { isEmailIdentifier } from "@/lib/phone";

export function ReturningMemberLogin({ flow }: { flow: "ride" | "partner" }) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = "h-12 w-full rounded-xl border border-[#e4d8ff] bg-white px-4 text-[#2f2347]";

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    try {
      const failure = await signIn(email.trim(), password);
      if (failure) {
        setError(/too many/i.test(failure) ? "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।" : "Email বা password মেলেনি।");
        return;
      }
      // Full reload so the saved session is read fresh and the passenger or rider page loads for her.
      window.location.replace(`/?flow=${flow}`);
      return;
    } catch {
      setError("লগইন করা যায়নি। আবার চেষ্টা করুন।");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Existing SheRides account">
      <h2 className="text-xl font-bold">আগের অ্যাকাউন্টে লগইন</h2>
      <p className="text-xs text-[#5e5276]">আগে যে email আর password দিয়ে ঢুকতেন সেটাই দিন।</p>
      <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="Email" aria-label="Email" />
      <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" aria-label="Password" />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <button type="submit" disabled={busy} className="public-action public-light disabled:opacity-60">
        {busy ? "অপেক্ষা করুন…" : "Login"}
      </button>
    </form>
  );
}
