"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";
import { uploadPublicImage } from "@/lib/storage";
import { PasswordCard } from "@/components/auth/MemberAccess";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { ImagePositioner } from "./ImagePositioner";

const field = "w-full bg-soft-off-white border border-surface-border rounded-lg px-4 py-3 focus:outline-none focus:border-accent-magenta focus:ring-2 focus:ring-accent-magenta/20";
const showMobile = (p: string | null | undefined) => (p ? (p.startsWith("880") ? `0${p.slice(3)}` : p) : null);

type PhoneState = {
  phone: string | null;
  request: { new_phone: string; status: "pending" | "approved" | "rejected"; reason: string | null; created_at: string } | null;
};

/** Profile picture, mobile number (changes need approval) and password: all in one place on her profile. */
export function AccountSettings() {
  return (
    <section className="mt-3 flex flex-col gap-3" aria-label="Account settings">
      <h2 className="font-label-lg text-secondary px-1">Account settings</h2>
      <ProfilePhoto />
      <MobileNumber />
      <PasswordCard />
    </section>
  );
}

function ProfilePhoto() {
  const { user, updateProfile } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const userId = user.id;

  async function save(prepared: File) {
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setMsg({ ok: true, text: "ছবি আপলোড হচ্ছে…" });
    try {
      const url = await uploadPublicImage(supabase, "avatars", userId, prepared, (n) => setMsg({ ok: true, text: `ছবি আপলোড হচ্ছে… ${n}%` }));
      const error = await updateProfile({ avatarUrl: url });
      setMsg(error ? { ok: false, text: error } : { ok: true, text: "প্রোফাইল ছবি বদলানো হয়েছে।" });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-surface p-4 flex items-center gap-4">
      <Avatar src={user.avatar} alt={user.fullName} size={64} className="h-16 w-16 rounded-full object-cover" />
      <div className="flex-1 min-w-0">
        <p className="font-label-lg">প্রোফাইল ছবি</p>
        <p className="font-body-sm text-secondary">Gallery বা camera থেকে পছন্দের ছবি দিন।</p>
        {msg && <p className={`mt-1 font-body-sm ${msg.ok ? "text-green-600" : "text-error"}`} role="status">{msg.text}</p>}
      </div>
      <label className={`btn btn-secondary h-11 px-4 text-sm shrink-0 cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
        <Icon name="photo_camera" size={18} /> বদলান
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.currentTarget.value = ""; }} />
      </label>
      {file && <ImagePositioner file={file} kind="avatar" onCancel={() => setFile(null)} onConfirm={(prepared) => { setFile(null); void save(prepared); }} />}
    </div>
  );
}

function MobileNumber() {
  const [state, setState] = useState<PhoneState | null>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/member/phone-change", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setState((await res.json()) as PhoneState);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function send() {
    setMsg(null);
    if (!/^01\d{9}$/.test(value.trim().replace(/[\s-]/g, ""))) return setMsg({ ok: false, text: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।" });
    setBusy(true);
    const res = await fetch("/api/member/phone-change", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: value }) }).catch(() => null);
    const out = (await res?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res?.ok) return setMsg({ ok: false, text: out?.error ?? "এখন পাঠানো যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।" });
    setValue("");
    setOpen(false);
    setMsg({ ok: true, text: "পাঠানো হয়েছে। Admin approve করলে নতুন নম্বর চালু হবে।" });
    void load();
  }

  const pending = state?.request?.status === "pending" ? state.request : null;
  const rejected = state?.request?.status === "rejected" ? state.request : null;

  return (
    <div className="card-surface p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Icon name="mobile" className="text-accent-magenta" />
        <div className="flex-1 min-w-0">
          <p className="font-label-lg">মোবাইল নম্বর</p>
          <p className="font-body-sm text-secondary">{showMobile(state?.phone) ?? (state ? "যোগ করা নেই" : "…")}</p>
        </div>
        {!open && (
          <button type="button" onClick={() => { setMsg(null); setOpen(true); }} className="btn btn-secondary h-11 px-4 text-sm shrink-0">
            বদলান
          </button>
        )}
      </div>
      {pending && (
        <p className="font-body-sm rounded-lg bg-amber-500/10 px-3 py-2 text-amber-700">
          নতুন নম্বর {showMobile(pending.new_phone)} approval-এর অপেক্ষায়। Approve না হওয়া পর্যন্ত পুরনো নম্বরই চালু থাকবে।
        </p>
      )}
      {rejected && !pending && (
        <p className="font-body-sm rounded-lg bg-red-500/10 px-3 py-2 text-error">
          {showMobile(rejected.new_phone)} approve হয়নি{rejected.reason ? `: ${rejected.reason}` : "।"}
        </p>
      )}
      {open && (
        <div className="flex flex-col gap-2">
          <input className={field} inputMode="tel" autoComplete="tel" value={value} onChange={(e) => setValue(e.target.value)} placeholder="নতুন নম্বর 01XXXXXXXXX" aria-label="New mobile number" />
          <p className="font-body-sm text-secondary">নিরাপত্তার জন্য admin approve করার পরেই নতুন নম্বর চালু হবে।</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void send()} className="btn btn-primary h-11 px-4 text-sm flex-1">
              {busy ? "পাঠানো হচ্ছে…" : "Approval-এর জন্য পাঠান"}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="btn btn-secondary h-11 px-4 text-sm">Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className={`font-body-sm ${msg.ok ? "text-green-600" : "text-error"}`} role="status">{msg.text}</p>}
    </div>
  );
}
