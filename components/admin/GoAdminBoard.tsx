"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { adminAssignGoRide, adminSetRideFare, adminCancelGoRide, closeResetRequest, reviewPhoneChange, deleteApplicationDocument, memberLogin, memberLoginLink, passengerSelfie, reviewGoApplication, reviewMember } from "@/app/admin/go/actions";
import type { MemberLogin } from "@/app/admin/go/actions";
import { ResetPasswordControls } from "@/components/admin/ResetPasswordControls";
import { Icon } from "@/components/ui/Icon";
import { KIND_LABEL, RIDE_STATUS_LABEL, formatTaka, type GoRideKind, type GoRideStatus } from "@/lib/go";

export type AdminGoApplication = {
  id: string;
  user_id: string;
  role: "passenger" | "rider";
  status: "pending" | "approved" | "rejected" | "suspended";
  full_name: string;
  nid_number: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  license_number: string | null;
  bike_brand: string | null;
  bike_model: string | null;
  bike_plate: string | null;
  bike_chassis: string | null;
  admin_notes: string | null;
  created_at: string;
  profile: { full_name: string; username: string; avatar_url: string | null } | null;
  docs: { label: string; url: string; field: string }[];
};

export type AdminResetRequest = { id: string; user_id: string; phone: string; created_at: string; full_name: string };

export type AdminPhoneChange = { id: string; user_id: string; old_phone: string | null; new_phone: string; created_at: string; full_name: string; avatar: string | null };

export type AdminPassenger = { id: string; full_name: string; phone: string | null; created_at: string };

export type AdminWaitingMember = { id: string; full_name: string; phone: string | null; created_at: string; selfie: string | null };

export type AdminGoRide = {
  id: string;
  rider_id: string | null;
  passenger_id?: string | null;
  completed_at: string | null;
  kind: GoRideKind;
  status: GoRideStatus;
  pickup_text: string;
  drop_text: string | null;
  fare: number;
  scheduled_at: string | null;
  created_at: string;
  rider_rating: number | null;
  rider_feedback: string | null;
  passenger_rating: number | null;
  passenger_feedback: string | null;
  passenger: { full_name: string } | null;
  rider: { full_name: string } | null;
};

type Tab = "pending" | "riders" | "passengers" | "rides";

const CHIP: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-500",
  approved: "bg-green-600/15 text-green-500",
  rejected: "bg-red-500/15 text-red-400",
  suspended: "bg-red-500/15 text-red-400",
};

function Photo({ doc, label }: { doc: { label: string; url: string } | undefined; label: string }) {
  if (!doc) {
    return (
      <div>
        <span className="flex aspect-[4/5] w-full items-center justify-center rounded-xl border border-white/10 bg-black/40 text-xs text-white/45">No photo</span>
        <span className="mt-1 block text-[11px] text-white/55">{label}</span>
      </div>
    );
  }
  const pdf = /\.pdf(?:$|\?)/i.test(doc.url);
  return (
    <a href={doc.url} target="_blank" rel="noreferrer" className="block">
      {pdf ? (
        <span className="flex aspect-[4/5] w-full items-center justify-center rounded-xl border border-white/10 bg-black/40 text-sm font-bold text-[#ffb95f]">PDF</span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={doc.url} alt={label} loading="lazy" className="aspect-[4/5] w-full rounded-xl border border-white/10 bg-black/40 object-cover" />
      )}
      <span className="mt-1 block text-[11px] text-white/55">{label}</span>
    </a>
  );
}

const doc = (app: AdminGoApplication, label: string) => app.docs.find((d) => d.label === label);

/** A document photo with a Delete button, so staff can remove a wrong or blurry upload while reviewing. */
function AppPhoto({ app, label, name }: { app: AdminGoApplication; label: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const found = doc(app, name);
  async function remove() {
    if (!found || !window.confirm(`Delete this ${name}? The file is removed for good and she can upload it again.`)) return;
    setBusy(true);
    setError(null);
    const result = await deleteApplicationDocument(app.id, found.field);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }
  return (
    <div>
      <Photo doc={found} label={label} />
      {found && (
        <button type="button" onClick={() => void remove()} disabled={busy} className="mt-1 text-[11px] font-semibold text-[#ffb4ab] disabled:opacity-50">
          {busy ? "Deleting…" : "Delete"}
        </button>
      )}
      {error && <p className="text-[11px] text-[#ffb4ab]" role="alert">{error}</p>}
    </div>
  );
}
const bikeText = (app: AdminGoApplication) => [app.bike_brand, app.bike_model].filter(Boolean).join(" ") || "Bike not given";

function Info({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b border-white/5 py-2 text-sm">
      <span className="text-white/55">{label}</span>
      <span className={`text-right ${mono ? "font-mono" : ""}`}>{value || "—"}</span>
    </div>
  );
}

/** Approve, or reject / suspend with a reason that is sent to the rider. */
function Decision({ app, mode }: { app: AdminGoApplication; mode: "pending" | "rider" }) {
  const router = useRouter();
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const negative = mode === "pending" ? "rejected" : "suspended";

  async function act(status: string, notes: string) {
    setBusy(true);
    setError(null);
    const result = await reviewGoApplication(app.id, status, notes);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  if (reasonOpen) {
    return (
      <div className="flex flex-col gap-2">
        <label className="text-sm font-semibold" htmlFor={`reason-${app.id}`}>
          {mode === "pending" ? "Why are you rejecting?" : "Why are you suspending?"} <span className="font-normal text-white/55">(she will see this)</span>
        </label>
        <textarea
          id={`reason-${app.id}`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={3}
          autoFocus
          placeholder="e.g. Selfie is blurry, please upload a clear one."
          className="w-full rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-2 text-sm text-[#e4e1e9]"
        />
        {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || reason.trim().length < 2}
            onClick={() => void act(negative, reason.trim())}
            className="h-11 flex-1 rounded-full bg-[#ffb4ab] px-4 text-sm font-semibold text-[#3b0907] disabled:opacity-50"
          >
            {busy ? "Sending…" : mode === "pending" ? "Reject & send reason" : "Suspend & send reason"}
          </button>
          <button type="button" disabled={busy} onClick={() => setReasonOpen(false)} className="h-11 rounded-full border border-white/15 px-4 text-sm">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      <div className="flex gap-2">
        {app.status !== "approved" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act("approved", "")}
            className="h-11 flex-1 rounded-full bg-gradient-to-br from-[#A855F7] to-[#6366F1] px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Saving…" : app.status === "suspended" ? "Re-activate" : "Approve"}
          </button>
        )}
        {(app.status === "pending" || app.status === "approved") && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setReasonOpen(true)}
            className="h-11 flex-1 rounded-full border border-[#ffb4ab] px-4 text-sm font-semibold text-[#ffb4ab]"
          >
            {mode === "pending" ? "Reject" : "Suspend"}
          </button>
        )}
      </div>
    </div>
  );
}

function PendingCard({ app }: { app: AdminGoApplication }) {
  const [more, setMore] = useState(false);
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#1f1f24] p-4 text-[#e4e1e9]">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">{app.full_name}</h3>
        <span className="shrink-0 text-xs text-white/50">{new Date(app.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <AppPhoto app={app} name="Selfie" label="Selfie" />
        <AppPhoto app={app} name="NID front" label="NID" />
        <AppPhoto app={app} name="Licence" label="Licence" />
      </div>
      {app.admin_notes?.startsWith("Phone conflict") && (
        <p className="rounded-xl border border-[#ffb4ab] p-3 text-sm font-semibold text-[#ffb4ab]" role="alert">
          ⚠ Duplicate? This mobile number already has a SheRides account. If it is the same woman, reject this one (reason: use your old account) — approving both leaves her stuck.
        </p>
      )}
      <p className="text-sm text-white/70">
        {bikeText(app)} · {app.bike_plate || "—"}
      </p>
      <button type="button" onClick={() => setMore((v) => !v)} className="self-start text-sm font-semibold text-[#ddb7ff]">
        {more ? "Hide details" : "More details"}
      </button>
      {more && (
        <div>
          <Info label="NID number" value={app.nid_number} mono />
          <Info label="Licence number" value={app.license_number} mono />
          <Info label="Chassis" value={app.bike_chassis} mono />
          <Info label="Emergency contact" value={[app.emergency_contact_name, app.emergency_contact_phone].filter(Boolean).join(" · ")} />
          <div className="mt-3 grid grid-cols-3 gap-2">
            <AppPhoto app={app} name="NID back" label="NID back" />
            <AppPhoto app={app} name="Bike papers" label="Bike papers" />
          </div>
        </div>
      )}
      <Decision app={app} mode="pending" />
    </article>
  );
}

function MemberCard({ member }: { member: AdminWaitingMember }) {
  const router = useRouter();
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function act(status: "approved" | "rejected") {
    setBusy(true);
    setError(null);
    const result = await reviewMember(member.id, status, reason);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#1f1f24] p-4 text-[#e4e1e9]">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold">{member.full_name}</h3>
          <p className="text-sm text-white/60">{member.phone ?? "No phone"} · Passenger</p>
        </div>
        <span className="shrink-0 text-xs text-white/50">{new Date(member.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })}</span>
      </div>
      <div className="w-32">
        <Photo doc={member.selfie ? { label: "Selfie", url: member.selfie } : undefined} label="Selfie" />
      </div>
      {reasonOpen && (
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={3}
          autoFocus
          aria-label={`Reason for rejecting ${member.full_name}`}
          placeholder="Why are you rejecting? (she will see this)"
          className="w-full rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-2 text-sm"
        />
      )}
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      <div className="flex gap-2">
        {reasonOpen ? (
          <>
            <button type="button" disabled={busy || reason.trim().length < 2} onClick={() => void act("rejected")} className="h-11 flex-1 rounded-full bg-[#ffb4ab] px-4 text-sm font-semibold text-[#3b0907] disabled:opacity-50">
              {busy ? "Sending…" : "Reject & send reason"}
            </button>
            <button type="button" disabled={busy} onClick={() => setReasonOpen(false)} className="h-11 rounded-full border border-white/15 px-4 text-sm">Cancel</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => void act("approved")} className="h-11 flex-1 rounded-full bg-gradient-to-br from-[#A855F7] to-[#6366F1] px-4 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? "Saving…" : "Approve"}
            </button>
            <button type="button" disabled={busy} onClick={() => setReasonOpen(true)} className="h-11 flex-1 rounded-full border border-[#ffb4ab] px-4 text-sm font-semibold text-[#ffb4ab]">Reject</button>
          </>
        )}
      </div>
    </article>
  );
}

const showMobile = (p: string | null) => (p ? (p.startsWith("880") ? `0${p.slice(3)}` : p) : null);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-BD", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" }) : "Never");

/** Main admin: one-time link that puts her back into this account on her phone. */
function LoginLink({ userId, mobile }: { userId: string; mobile: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  async function make() {
    setBusy(true);
    setError(null);
    setCopied(false);
    const result = await memberLoginLink(userId);
    setBusy(false);
    if (result.url) setUrl(result.url);
    else setError(result.error ?? "Could not make the link.");
  }
  const message = url ? `SheRides: এই link-এ tap করুন, আপনার account-এ ঢুকে যাবেন (১ ঘণ্টা, একবারই কাজ করবে):\n${url}` : "";
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[#3ddc84] p-3">
      <p className="text-sm font-semibold">Can&apos;t get in? Send her a login link</p>
      <p className="text-sm text-white/70">For a new phone, a cleared app, or if she signed up again by mistake. She taps it once and is back in this account. Works for 1 hour, one time only.</p>
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      {!url ? (
        <button type="button" disabled={busy} onClick={() => void make()} className="h-12 self-start rounded-full bg-gradient-to-br from-[#A855F7] to-[#6366F1] px-5 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Making link…" : "Make login link"}
        </button>
      ) : (
        <div className="flex flex-wrap gap-2">
          {mobile && (
            <a href={`https://wa.me/88${mobile}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-1 rounded-full bg-gradient-to-br from-[#A855F7] to-[#6366F1] px-5 text-sm font-semibold text-white">
              <Icon name="send" size={18} /> Send on WhatsApp
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(message).then(() => setCopied(true));
            }}
            className="inline-flex h-12 items-center gap-1 rounded-full border border-white/15 px-5 text-sm font-semibold"
          >
            <Icon name="content_copy" size={18} /> {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      )}
    </div>
  );
}

/** How she signs in, when she last did, other accounts that look like her, and (main admin) a password reset. */
function LoginCard({ userId, canResetPassword }: { userId: string; canResetPassword: boolean }) {
  const [login, setLogin] = useState<MemberLogin | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setLogin(null);
    setError(null);
    void memberLogin(userId).then((r) => {
      if (!live) return;
      if (r.login) setLogin(r.login);
      else setError(r.error ?? "Could not load sign-in details.");
    });
    return () => {
      live = false;
    };
  }, [userId]);
  const mobile = showMobile(login?.mobile ?? null);
  const how =
    login?.method === "mobile" ? "Mobile number + password" : login?.method === "email" ? "Email + password" : "Cannot sign in (duplicate sign-up)";
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#1f1f24] p-4" aria-label="Sign-in and password">
      <h3 className="font-semibold">Sign-in &amp; password</h3>
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      {!login && !error && <span className="h-24 animate-pulse rounded-xl bg-white/10" />}
      {login && (
        <>
          <div>
            <Info label="Signs in with" value={how} />
            {login.method === "email" ? <Info label="Email" value={login.email} mono /> : <Info label="Mobile (login ID)" value={mobile} mono />}
            {login.method === "email" && <Info label="Mobile" value={mobile} mono />}
            <Info label="Last sign-in" value={when(login.lastSignIn)} />
            <Info label="Account made" value={when(login.createdAt)} />
          </div>
          {mobile && (
            <div className="flex flex-wrap gap-2">
              <a href={`tel:${mobile}`} className="inline-flex h-11 items-center gap-1 rounded-full border border-white/15 px-4 text-sm font-semibold">
                <Icon name="mobile" size={18} /> Call
              </a>
              <a href={`https://wa.me/88${mobile}`} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1 rounded-full border border-white/15 px-4 text-sm font-semibold">
                <Icon name="chat" size={18} /> WhatsApp
              </a>
            </div>
          )}
          {login.duplicates.length > 0 && (
            <div className="rounded-xl border border-[#ffb4ab] p-3 text-sm text-[#ffb4ab]" role="alert">
              <p className="font-semibold">⚠ Another account looks like the same woman (same NID or mobile)</p>
              <ul className="mt-1">
                {login.duplicates.map((d, i) => (
                  <li key={i}>
                    {d.name} · {showMobile(d.mobile) ?? "no mobile"} · {d.status}
                  </li>
                ))}
              </ul>
              <p className="mt-1">Keep only one. Approve one account and reject the other with a reason.</p>
            </div>
          )}
          {canResetPassword && login.method !== "none" && <LoginLink userId={userId} mobile={mobile} />}
          {canResetPassword && login.method !== "none" && (
            <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
              <p className="text-sm text-white/70">
                Password: hidden for safety, nobody can see it. She can set her own inside the app (আমার password). If she forgot it, she taps &quot;Password ভুলে গেছি&quot; and her request appears in Pending, or send the login link above now. You can also set one here and tell her.
              </p>
              <div className="flex justify-end">
                <ResetPasswordControls userId={userId} startOpen />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** "Password ভুলে গেছি" request: send her a one-time login link, then mark it done. */
function ResetCard({ request, canSendLink }: { request: AdminResetRequest; canSendLink: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mobile = showMobile(request.phone);
  async function done() {
    setBusy(true);
    const result = await closeResetRequest(request.id);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-[#3ddc84] bg-[#1f1f24] p-4 text-[#e4e1e9]">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold">{request.full_name}</h3>
          <p className="text-sm text-white/60">{mobile} · Password ভুলে গেছে</p>
        </div>
        <span className="shrink-0 text-xs text-white/50">{when(request.created_at)}</span>
      </div>
      {canSendLink ? <LoginLink userId={request.user_id} mobile={mobile} /> : <p className="text-sm text-white/70">Main admin login link পাঠাবেন।</p>}
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void done()} className="h-11 self-start rounded-full border border-white/15 px-4 text-sm font-semibold disabled:opacity-50">
        {busy ? "Saving…" : "Done — link sent"}
      </button>
    </article>
  );
}

function PhoneChangeCard({ request }: { request: AdminPhoneChange }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function act(status: "approved" | "rejected") {
    setBusy(true);
    setError(null);
    const result = await reviewPhoneChange(request.id, status, reason);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-[#A855F7] bg-[#1f1f24] p-4 text-[#e4e1e9]">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold">{request.full_name}</h3>
          <p className="text-sm text-white/60">মোবাইল নম্বর বদলাতে চান</p>
        </div>
        <span className="shrink-0 text-xs text-white/50">{when(request.created_at)}</span>
      </div>
      <p className="text-sm">
        <span className="text-white/60">পুরনো:</span> {showMobile(request.old_phone) ?? "—"} <span className="mx-1">→</span>
        <span className="text-white/60">নতুন:</span> <span className="font-bold">{showMobile(request.new_phone)}</span>
      </p>
      {rejecting && (
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reject করার কারণ (সে দেখতে পাবে)" aria-label="Reason" className="h-11 rounded-xl border border-white/15 bg-black/30 px-3 text-sm" />
      )}
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {!rejecting && (
          <button type="button" disabled={busy} onClick={() => void act("approved")} className="h-11 rounded-full bg-[#3ddc84] px-5 text-sm font-bold text-black disabled:opacity-50">
            {busy ? "Saving…" : "Approve"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => (rejecting ? void act("rejected") : setRejecting(true))} className="h-11 rounded-full border border-white/15 px-5 text-sm font-semibold disabled:opacity-50">
          {rejecting ? "Reject পাঠান" : "Reject"}
        </button>
        {rejecting && (
          <button type="button" disabled={busy} onClick={() => setRejecting(false)} className="h-11 px-3 text-sm text-white/60">Cancel</button>
        )}
      </div>
    </article>
  );
}

function RiderDetail({ app, rides, onBack, canResetPassword }: { app: AdminGoApplication; rides: AdminGoRide[]; onBack: () => void; canResetPassword: boolean }) {
  const done = rides.filter((r) => r.status === "completed");
  const rated = done.filter((r) => r.rider_rating != null);
  const average = rated.length ? rated.reduce((sum, r) => sum + (r.rider_rating ?? 0), 0) / rated.length : null;
  return (
    <div className="flex flex-col gap-4 text-[#e4e1e9]">
      <button type="button" onClick={onBack} className="flex items-center gap-1 self-start text-sm font-semibold text-[#ddb7ff]">
        <Icon name="arrow_back" size={18} /> All riders
      </button>
      <div className="flex items-center gap-3">
        <div className="w-16 shrink-0">
          <Photo doc={doc(app, "Selfie")} label="" />
        </div>
        <div>
          <h2 className="text-xl font-bold">{app.full_name}</h2>
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${CHIP[app.status]}`}>{app.status}</span>
        </div>
      </div>
      {app.status === "suspended" && app.admin_notes && <p className="text-sm text-[#ffb4ab]">Reason: {app.admin_notes}</p>}
      <section className="rounded-2xl border border-white/10 bg-[#1f1f24] p-4">
        <Info label="Driving licence" value={app.license_number} mono />
        <Info label="NID number" value={app.nid_number} mono />
        <Info label="Bike" value={bikeText(app)} />
        <Info label="Plate" value={app.bike_plate} />
        <Info label="Chassis" value={app.bike_chassis} mono />
        <Info label="Emergency contact" value={[app.emergency_contact_name, app.emergency_contact_phone].filter(Boolean).join(" · ")} />
        <Info label="Rides done" value={`${done.length}${average != null ? ` · ★${average.toFixed(1)}` : ""} · ${formatTaka(done.reduce((s, r) => s + r.fare, 0))}`} />
        <Info label="Joined" value={new Date(app.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })} />
      </section>
      <LoginCard userId={app.user_id} canResetPassword={canResetPassword} />
      <div className="grid grid-cols-3 gap-2">
        <AppPhoto app={app} name="Selfie" label="Selfie" />
        <AppPhoto app={app} name="Licence" label="Licence" />
        <AppPhoto app={app} name="NID front" label="NID front" />
        <AppPhoto app={app} name="NID back" label="NID back" />
        <AppPhoto app={app} name="Bike papers" label="Bike papers" />
      </div>
      {rides.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#1f1f24] p-4">
          <h3 className="mb-2 font-semibold">Recent rides</h3>
          <ul className="flex flex-col gap-2">
            {rides.slice(0, 10).map((ride) => (
              <li key={ride.id} className="border-t border-white/5 pt-2 text-sm">
                <p className="flex justify-between gap-3">
                  <span className="truncate">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</span>
                  <span className="shrink-0">{formatTaka(ride.fare)}</span>
                </p>
                <p className="text-white/50">
                  {new Date(ride.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })} · {RIDE_STATUS_LABEL[ride.status]}
                  {ride.rider_rating ? ` · ★${ride.rider_rating}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Decision app={app} mode="rider" />
    </div>
  );
}

/** One passenger: selfie, phone, join date and her rides. */
function PassengerDetail({ passenger, rides, onBack, canResetPassword }: { passenger: AdminPassenger; rides: AdminGoRide[]; onBack: () => void; canResetPassword: boolean }) {
  const [selfie, setSelfie] = useState<string | null | undefined>(undefined);
  const [nidPhoto, setNidPhoto] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void passengerSelfie(passenger.id).then((r) => {
      if (!live) return;
      setSelfie(r.url);
      setNidPhoto(r.nid ?? null);
    });
    return () => {
      live = false;
    };
  }, [passenger.id]);
  const done = rides.filter((r) => r.status === "completed");
  return (
    <div className="flex flex-col gap-4 text-[#e4e1e9]">
      <button type="button" onClick={onBack} className="flex items-center gap-1 self-start text-sm font-semibold text-[#ddb7ff]">
        <Icon name="arrow_back" size={18} /> All passengers
      </button>
      <div className="flex items-center gap-3">
        <div className="w-24 shrink-0">
          {selfie === undefined ? (
            <span className="flex aspect-[4/5] w-full animate-pulse rounded-xl bg-white/10" />
          ) : (
            <Photo doc={selfie ? { label: "Selfie", url: selfie } : undefined} label="Selfie" />
          )}
        </div>
        {nidPhoto && (
          <div className="w-24 shrink-0">
            <Photo doc={{ label: "NID", url: nidPhoto }} label="NID" />
          </div>
        )}
        <div>
          <h2 className="text-xl font-bold">{passenger.full_name}</h2>
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${CHIP.approved}`}>Approved passenger</span>
        </div>
      </div>
      <section className="rounded-2xl border border-white/10 bg-[#1f1f24] p-4">
        <Info label="Mobile" value={passenger.phone} mono />
        <Info label="Rides done" value={`${done.length} · ${formatTaka(done.reduce((s, r) => s + r.fare, 0))}`} />
        <Info label="Joined" value={new Date(passenger.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })} />
      </section>
      <LoginCard userId={passenger.id} canResetPassword={canResetPassword} />
      {rides.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#1f1f24] p-4">
          <h3 className="mb-2 font-semibold">Recent rides</h3>
          <ul className="flex flex-col gap-2">
            {rides.slice(0, 10).map((ride) => (
              <li key={ride.id} className="border-t border-white/5 pt-2 text-sm">
                <p className="flex justify-between gap-3">
                  <span className="truncate">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</span>
                  <span className="shrink-0">{formatTaka(ride.fare)}</span>
                </p>
                <p className="text-white/50">
                  {new Date(ride.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })} · {RIDE_STATUS_LABEL[ride.status]}
                  {ride.rider?.full_name ? ` · ${ride.rider.full_name}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type QueuedRide = { id: string; pickup_text: string; drop_text: string | null; scheduled_at: string | null; passenger?: string; kind?: string; fare?: number | null; hire_hours?: number | null };
type ApprovedCaptain = { user_id: string; full_name: string };

function RideAssignment({ ride, captains }: { ride: QueuedRide; captains: ApprovedCaptain[] }) {
  const [captain, setCaptain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fare, setFare] = useState(String(ride.fare ?? ""));
  const [fareMsg, setFareMsg] = useState<string>();
  const hire = ride.kind === "hire";
  async function saveFare() {
    setFareMsg(undefined);
    const value = Number(fare);
    const result = await adminSetRideFare(ride.id, Math.round(value));
    setFareMsg(result.error ?? "Fare saved. The passenger is notified.");
  }
  return (
    <form className={`card-surface flex flex-wrap items-end gap-3 p-4 ${hire ? "border-2 border-[#ffa95c]" : ""}`} onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setError(undefined);
      try {
        const result = await adminAssignGoRide(ride.id, captain);
        if (result.error) setError(result.error);
      } catch {
        setError("Could not assign this ride. Refresh the queue and try again.");
      } finally {
        setBusy(false);
      }
    }}>
      <div className="min-w-48 flex-1">
        <p className="font-semibold">
          {ride.passenger || "Passenger"}{" "}
          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${hire ? "bg-[#fff0e0] text-[#8a4a00]" : ride.scheduled_at ? "bg-[#efe7ff] text-[#4a2e8a]" : "bg-[#e3faf6] text-[#0a3f3a]"}`}>
            {hire ? `Hire ${ride.hire_hours ?? ""}h · needs your approval` : ride.scheduled_at ? "Pre-book" : "Ride now"}
          </span>
        </p>
        <p className="text-sm text-secondary">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</p>
        <p className="text-sm text-secondary">{ride.scheduled_at ? new Date(ride.scheduled_at).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "Ride now"}</p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Approved captain
        <select className="rounded-lg border border-surface-border bg-surface p-2" value={captain} onChange={(event) => setCaptain(event.target.value)} disabled={busy}>
          <option value="">Select a captain</option>
          {captains.map((candidate) => <option key={candidate.user_id} value={candidate.user_id}>{candidate.full_name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Fare (৳)
        <span className="flex gap-2">
          <input inputMode="numeric" value={fare} onChange={(event) => setFare(event.target.value.replace(/\D/g, "").slice(0, 5))} className="w-24 rounded-lg border border-surface-border bg-surface p-2" />
          <button type="button" className="btn btn-secondary h-10 min-h-10 px-3 text-sm" onClick={() => void saveFare()}>Set</button>
        </span>
      </label>
      <button type="submit" className="btn btn-primary disabled:opacity-50" disabled={!captain || busy}>{busy ? "Assigning…" : hire ? "Confirm hire" : "Assign ride"}</button>
      {fareMsg && <p role="status" className="w-full text-sm text-secondary">{fareMsg}</p>}
      {error && <p role="alert" className="w-full text-sm text-error">{error}</p>}
    </form>
  );
}

export function GoAdminBoard({
  applications,
  members,
  passengers = [],
  resets = [],
  phoneChanges = [],
  rides,
  queue,
  captains,
  assignmentError,
  canResetPassword = false,
}: {
  applications: AdminGoApplication[];
  members: AdminWaitingMember[];
  passengers?: AdminPassenger[];
  resets?: AdminResetRequest[];
  phoneChanges?: AdminPhoneChange[];
  rides: AdminGoRide[];
  queue: QueuedRide[];
  captains: ApprovedCaptain[];
  assignmentError: string | null;
  canResetPassword?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("pending");
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const riders = applications.filter((a) => a.role === "rider");
  const pending = riders.filter((a) => a.status === "pending");
  const team = riders.filter((a) => a.status === "approved" || a.status === "suspended");
  const live = rides.filter((r) => r.status === "requested" || r.status === "accepted" || r.status === "in_progress");
  const ridesByRider = new Map<string, AdminGoRide[]>();
  for (const ride of rides) {
    if (!ride.rider_id) continue;
    const list = ridesByRider.get(ride.rider_id) ?? [];
    list.push(ride);
    ridesByRider.set(ride.rider_id, list);
  }
  const q = query.trim().toLowerCase();
  const shownTeam = team.filter((a) => !q || [a.full_name, a.bike_plate, a.license_number].some((v) => v?.toLowerCase().includes(q)));
  const opened = openId ? team.find((a) => a.id === openId) : undefined;
  const shownPassengers = passengers.filter((p) => !q || [p.full_name, p.phone].some((v) => v?.toLowerCase().includes(q)));
  const openedPassenger = tab === "passengers" && openId ? passengers.find((p) => p.id === openId) : undefined;
  const rideCount = queue.length + live.length;

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "pending", label: "Pending", n: pending.length + members.length + resets.length + phoneChanges.length },
    { id: "riders", label: "Riders", n: team.length },
    { id: "passengers", label: "Passengers", n: passengers.length },
    { id: "rides", label: "Rides", n: rideCount },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Admin sections" className="grid grid-cols-2 gap-1 rounded-3xl sm:grid-cols-4 sm:rounded-full border border-white/10 bg-[#1f1f24] p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setOpenId(null);
            }}
            className={`h-11 rounded-full text-sm font-semibold ${tab === t.id ? "bg-gradient-to-br from-[#A855F7] to-[#6366F1] text-white" : "text-white/70"}`}
          >
            {t.label} {t.n > 0 && <span className="opacity-80">({t.n})</span>}
          </button>
        ))}
      </div>

      {tab === "pending" &&
        (pending.length + members.length + resets.length + phoneChanges.length ? (
          <>
            {resets.map((r) => <ResetCard key={r.id} request={r} canSendLink={canResetPassword} />)}
            {phoneChanges.map((r) => <PhoneChangeCard key={r.id} request={r} />)}
            {pending.map((app) => <PendingCard key={app.id} app={app} />)}
            {members.map((member) => <MemberCard key={member.id} member={member} />)}
          </>
        ) : (
          <p className="rounded-2xl bg-[#1f1f24] p-8 text-center text-sm text-white/60">No pending applications.</p>
        ))}

      {tab === "riders" &&
        (opened ? (
          <RiderDetail app={opened} rides={ridesByRider.get(opened.user_id) ?? []} onBack={() => setOpenId(null)} canResetPassword={canResetPassword} />
        ) : (
          <>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, plate, licence"
              aria-label="Search riders"
              className="h-12 w-full rounded-full border border-white/10 bg-[#1f1f24] px-5 text-sm"
            />
            <ul className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1f1f24]">
              {shownTeam.map((app) => {
                const selfie = doc(app, "Selfie");
                return (
                  <li key={app.id} className="border-b border-white/5 last:border-0">
                    <button type="button" onClick={() => setOpenId(app.id)} className="flex w-full items-center gap-3 p-3 text-left">
                      {selfie ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={selfie.url} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10">
                          <Icon name="person" size={20} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{app.full_name}</span>
                        <span className="block truncate text-xs text-white/55">{bikeText(app)} · {app.bike_plate || "—"}</span>
                      </span>
                      {app.status === "suspended" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP.suspended}`}>Suspended</span>}
                      <Icon name="chevron_right" className="text-white/40" />
                    </button>
                  </li>
                );
              })}
              {!shownTeam.length && <li className="p-8 text-center text-sm text-white/60">{q ? "No rider matches." : "No approved riders yet."}</li>}
            </ul>
          </>
        ))}

      {tab === "passengers" &&
        (openedPassenger ? (
          <PassengerDetail
            passenger={openedPassenger}
            rides={rides.filter((r) => r.passenger_id === openedPassenger.id)}
            onBack={() => setOpenId(null)}
            canResetPassword={canResetPassword}
          />
        ) : (
          <>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or mobile"
              aria-label="Search passengers"
              className="h-12 w-full rounded-full border border-white/10 bg-[#1f1f24] px-5 text-sm"
            />
            <ul className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1f1f24]">
              {shownPassengers.map((p) => (
                <li key={p.id} className="border-b border-white/5 last:border-0">
                  <button type="button" onClick={() => setOpenId(p.id)} className="flex w-full items-center gap-3 p-3 text-left">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10">
                      <Icon name="person" size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p.full_name}</span>
                      <span className="block truncate text-xs text-white/55">{p.phone ?? "No mobile"}</span>
                    </span>
                    <Icon name="chevron_right" className="text-white/40" />
                  </button>
                </li>
              ))}
              {!shownPassengers.length && <li className="p-8 text-center text-sm text-white/60">{q ? "No passenger matches." : "No approved passengers yet."}</li>}
            </ul>
          </>
        ))}

      {tab === "rides" && (
        <div className="flex flex-col gap-3">
          {assignmentError ? (
            <p role="alert" className="text-error">{assignmentError}</p>
          ) : (
            queue.map((ride) => <RideAssignment key={ride.id} ride={ride} captains={captains} />)
          )}
          {live.map((ride) => (
            <article key={ride.id} className="card-surface flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-label-lg">{ride.passenger?.full_name ?? "Passenger"}</span>
                <Icon name="arrow_forward" size={16} className="text-tertiary" />
                <span className="font-label-lg">{ride.rider?.full_name ?? "No rider yet"}</span>
                <span className="ml-auto font-label-lg">{formatTaka(ride.fare)}</span>
              </div>
              <p className="font-body-sm text-tertiary">
                {KIND_LABEL[ride.kind]} · {RIDE_STATUS_LABEL[ride.status]} · {ride.pickup_text}
                {ride.drop_text ? ` → ${ride.drop_text}` : ""}
              </p>
              {(ride.status === "requested" || ride.status === "accepted") && (
                <button
                  type="button"
                  onClick={async () => {
                    const result = await adminCancelGoRide(ride.id);
                    if (!result.error) router.refresh();
                  }}
                  className="self-end h-9 rounded-lg border border-error px-4 text-sm font-semibold text-error"
                >
                  Cancel ride
                </button>
              )}
            </article>
          ))}
          {!assignmentError && rideCount === 0 && <p className="rounded-2xl bg-[#1f1f24] p-8 text-center text-sm text-white/60">No rides waiting.</p>}
        </div>
      )}
    </div>
  );
}
