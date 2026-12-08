"use client";

import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import "./staff-login.css";

type View = "login" | "recover";

/** Admin and moderator sign-in. The page emails a one-time link. Password remains at ?password=1. */
export function StaffLoginPanel() {
  const params = useSearchParams();
  const passwordFallback = params.get("password") === "1";
  const linkProblem = params.get("link");
  const [view, setView] = useState<View>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function switchView(next: View) {
    setView(next);
    setError(null);
    setNotice(null);
    setPassword("");
  }

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/staff-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: string; error?: string };
      if (res.ok && data.ok) setNotice(data.ok);
      else setError(data.error ?? "Could not send the sign-in link. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (busy || done) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/staff-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; next?: string; error?: string };
      if (res.ok && data.ok) {
        setDone(true);
        window.setTimeout(() => window.location.assign(data.next ?? "/admin"), 700);
        return;
      }
      setError(data.error ?? "Could not sign in. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function recover(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/staff-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: string; error?: string };
      if (res.ok && data.ok) setNotice(data.ok);
      else setError(data.error ?? "Could not send the reset email.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  const recovering = passwordFallback && view === "recover";

  return (
    <main className="sa-root">
      <div className="sa-wrap">
        <section className="sa-card" aria-labelledby="sa-title">
          <div className="sa-logo">
            <Logo variant="lockup" height={150} priority />
          </div>
          <div className="grid justify-items-center">
            <span className="sa-pill">
              <span className="sa-dot" aria-hidden="true" />
              <Icon name="verified_user" size={15} filled /> Secure Portal
            </span>
            <h1 id="sa-title" className="sa-title">{recovering ? "Reset Password" : "Staff Access"}</h1>
            <p className="sa-sub">{recovering ? "We will email a reset link to staff accounts." : "Admin & Moderator Portal"}</p>
          </div>

          {linkProblem && !recovering && (
            <p className="sa-msg sa-err mb-4" role="alert">
              <Icon name="block" size={18} /> {passwordFallback
                ? "This private link is no longer valid. Sign in with your email and password."
                : "This private link is no longer valid. Enter your email to get a new sign-in link."}
            </p>
          )}

          <form
            onSubmit={(e) => void (recovering ? recover(e) : passwordFallback ? signIn(e) : sendLink(e))}
            className="grid gap-4"
            noValidate={false}
          >
            <label className="sa-label">
              Email
              <span className="sa-field">
                <span className="sa-lead"><Icon name="mail" size={20} /></span>
                <input
                  className="sa-input"
                  type="email"
                  name="email"
                  required
                  autoComplete={passwordFallback ? "username" : "email"}
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@sherides.online"
                  aria-invalid={Boolean(error) || undefined}
                />
              </span>
            </label>

            {passwordFallback && !recovering && (
              <label className="sa-label">
                Password
                <span className="sa-field">
                  <span className="sa-lead"><Icon name="lock" size={20} /></span>
                  <input
                    className="sa-input"
                    type={show ? "text" : "password"}
                    name="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    aria-invalid={Boolean(error) || undefined}
                  />
                  <button
                    type="button"
                    className="sa-eye"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? "Hide password" : "Show password"}
                    aria-pressed={show}
                  >
                    <Icon name={show ? "visibility_off" : "visibility"} size={22} />
                  </button>
                </span>
              </label>
            )}

            {!passwordFallback && (
              <p className="sa-hint">We email a one-time link. It signs you in when you open it.</p>
            )}

            <div aria-live="polite" className="grid gap-3 empty:hidden">
              {error && <p className="sa-msg sa-err" role="alert"><Icon name="block" size={18} /> {error}</p>}
              {notice && <p className="sa-msg sa-good" role="status"><Icon name="mark_email_read" size={18} /> {notice}</p>}
              {done && <p className="sa-msg sa-good" role="status"><Icon name="check_circle" size={18} /> Signed in. Opening your dashboard…</p>}
            </div>

            <button type="submit" className={`sa-btn${done ? " sa-ok" : ""}`} disabled={busy || done} aria-busy={busy}>
              {busy ? <span className="sa-spin" aria-hidden="true" /> : done ? <Icon name="check_circle" size={22} filled /> : null}
              {busy
                ? (recovering ? "Sending…" : passwordFallback ? "Signing in…" : "Sending…")
                : done
                  ? "Welcome back"
                  : recovering
                    ? "Send reset link"
                    : passwordFallback
                      ? (<>Sign In <Icon name="arrow_forward" size={20} /></>)
                      : "Email me a sign-in link"}
            </button>

            {passwordFallback && (
              <div className="flex justify-center">
                <button type="button" className="sa-link" onClick={() => switchView(recovering ? "login" : "recover")}>
                  {recovering ? "Back to sign in" : "Forgot password?"}
                </button>
              </div>
            )}
          </form>
        </section>
        <p className="sa-foot">© 2026 SheRides Bangladesh</p>
      </div>
    </main>
  );
}
