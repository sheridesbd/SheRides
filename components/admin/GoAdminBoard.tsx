"use client";

import { PushToggle } from "@/components/notifications/PushToggle";
import { useFocusRide } from "@/lib/useFocusRide";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { adminAssignGoRide, adminSetRideFare, adminCancelGoRide, reviewGoApplication, reviewPartnerApplication } from "@/app/admin/go/actions";
import { Icon } from "@/components/ui/Icon";
import { BookingSections } from "@/components/admin/BookingSections";
import { KIND_LABEL, RIDE_STATUS_LABEL, formatTaka, type GoRideKind, type GoRideStatus } from "@/lib/go";
import { acceptMinutesLeft, busyRiderIds, openToRiders, pickupPassed, type RideEvent } from "@/lib/booking-rules";

export type AdminGoApplication = {
  id: string;
  user_id: string;
  role: "passenger" | "rider";
  status: "pending" | "approved" | "rejected" | "suspended";
  full_name: string;
  nid_number: string;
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
  docs: { label: string; url: string }[];
};

export type AdminPartnerLead = {
  id: string;
  full_name: string;
  phone: string;
  area: string;
  vehicle_type: string;
  commitment: string;
  note: string | null;
  created_at: string;
  status: "pending" | "approved" | "rejected";
  admin_notes: string | null;
};

export type AdminRideEvent = RideEvent & { id: string; ride_id: string };

export type AdminGoRide = {
  accepted_at: string | null;
  passenger_id: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  id: string;
  rider_id: string | null;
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

type Filter = "pending" | "approved" | "rejected" | "suspended";
type Role = "rider" | "passenger";

const CHIP: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-700",
  approved: "bg-green-600/15 text-green-700",
  rejected: "bg-red-500/15 text-red-600",
  suspended: "bg-red-500/15 text-red-600",
};

function maskNid(value: string) {
  return value.length <= 4 ? value : `${"•".repeat(value.length - 4)}${value.slice(-4)}`;
}

/** Ride history for one rider, built from the rides the admin page already loaded. */
function RiderHistory({ rides }: { rides: AdminGoRide[] }) {
  const [open, setOpen] = useState(false);
  const done = rides.filter((r) => r.status === "completed");
  const cancelled = rides.filter((r) => r.status === "cancelled").length;
  const rated = done.filter((r) => r.rider_rating != null);
  const average = rated.length ? rated.reduce((sum, r) => sum + (r.rider_rating ?? 0), 0) / rated.length : null;
  const earned = done.reduce((sum, r) => sum + r.fare, 0);

  return (
    <div className="rounded-xl border border-surface-border p-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full flex items-center gap-3 text-left">
        <Icon name="history" className="text-accent-magenta" />
        <span className="flex-1 font-body-sm">
          <span className="font-label-lg">{done.length} completed</span> · {cancelled} cancelled · {formatTaka(earned)}
          {average != null ? ` · ★${average.toFixed(1)}` : ""}
        </span>
        <Icon name={open ? "expand_less" : "expand_more"} />
      </button>
      {open &&
        (rides.length ? (
          <ul className="mt-3 flex flex-col gap-2">
            {rides.slice(0, 15).map((ride) => (
              <li key={ride.id} className="font-body-sm border-t border-surface-border pt-2">
                <p className="flex justify-between gap-3">
                  <span className="truncate">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</span>
                  <span className="shrink-0 font-label-lg">{formatTaka(ride.fare)}</span>
                </p>
                <p className="text-tertiary">
                  {new Date(ride.created_at).toLocaleDateString("en-BD", { timeZone: "Asia/Dhaka" })} · {RIDE_STATUS_LABEL[ride.status]} · {ride.passenger?.full_name ?? "Passenger"}
                  {ride.rider_rating ? ` · ★${ride.rider_rating}` : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 font-body-sm text-tertiary">No rides in the latest 300 platform rides.</p>
        ))}
    </div>
  );
}

function DocThumb({ doc }: { doc: { label: string; url: string } | undefined }) {
  if (!doc) return <span className="text-xs text-tertiary">Missing</span>;
  const pdf = /\.pdf(?:$|\?)/i.test(doc.url);
  return (
    <a href={doc.url} target="_blank" rel="noreferrer" className="block">
      {pdf ? (
        <span className="flex aspect-[4/5] w-full items-center justify-center rounded-xl border border-white/10 bg-black/40 text-sm font-bold text-[#ffb95f]">
          PDF
        </span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={doc.url} alt={doc.label} className="aspect-[4/5] w-full rounded-xl object-cover border border-white/10 bg-black/40" />
      )}
      <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-white/50">{doc.label}</span>
    </a>
  );
}

function VerificationRow({ app, rides }: { app: AdminGoApplication; rides: AdminGoRide[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState(app.admin_notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNid, setShowNid] = useState(false);

  async function act(status: string) {
    if ((status === "rejected" || status === "suspended") && !notes.trim()) {
      setError("Write a short reason so she knows what to fix.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await reviewGoApplication(app.id, status, notes);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  const selfie = app.docs.find((d) => d.label === "Selfie");
  const nidFront = app.docs.find((d) => d.label === "NID front");
  const extraDocs = app.docs.filter((doc) => doc.label !== "Selfie" && doc.label !== "NID front");

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#1f1f24] p-4 text-[#e4e1e9]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{app.full_name}</h3>
          <p className="text-sm text-white/60">{app.profile?.full_name ?? "No profile name"} · {new Date(app.created_at).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" })}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Case</p>
          <p className="font-mono text-sm text-[#ddb7ff]">#{app.id.slice(0, 8)}</p>
        </div>
      </div>
      <p className="text-xs text-white/55">Compare the selfie with the NID and review the required documents before approving.</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">Selfie photo</p>
          <DocThumb doc={selfie} />
        </div>
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">NID</p>
          <DocThumb doc={nidFront} />
        </div>
      </div>
      <button type="button" onClick={() => setShowNid((value) => !value)} className="text-left">
        <span className="block text-[10px] font-bold uppercase tracking-wide text-white/45">NID number · tap to {showNid ? "hide" : "show"}</span>
        <span className="font-mono text-sm">{showNid ? app.nid_number : maskNid(app.nid_number)}</span>
      </button>
      {app.role === "rider" && (
        <p className="text-sm text-white/70">
          {[app.bike_brand, app.bike_model].filter(Boolean).join(" ") || "Bike not given"} · {app.bike_plate ?? "no plate"}
          <span className="block font-mono text-xs">Chassis: {app.bike_chassis ?? "not given"}</span>
        </p>
      )}
      {app.emergency_contact_name && (
        <p className="text-sm text-white/70">Emergency contact on file: {app.emergency_contact_name}. The phone stays hidden on this card.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${CHIP[app.status]}`}>{app.status}</span>
        {extraDocs.map((doc) => (
          <a key={doc.label} href={doc.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[#ddb7ff]">
            {doc.label}
          </a>
        ))}
      </div>
      <input
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        maxLength={500}
        placeholder="Note (required to reject)"
        className="w-full rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-2 text-sm text-[#e4e1e9]"
      />
      {error && <p className="text-sm text-[#ffb4ab]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {app.status !== "approved" && (
          <button type="button" disabled={busy} onClick={() => void act("approved")} className="h-11 rounded-full bg-gradient-to-br from-[#A855F7] to-[#6366F1] px-4 text-sm font-semibold text-white">
            Approve & Activate {app.role === "rider" ? "Rider" : "Passenger"}
          </button>
        )}
        {app.status === "pending" && (
          <button type="button" disabled={busy} onClick={() => void act("rejected")} className="h-11 rounded-full border border-[#ffb4ab] px-4 text-sm font-semibold text-[#ffb4ab]">
            Flag Discrepancy / Reject
          </button>
        )}
        {app.status === "approved" && (
          <button type="button" disabled={busy} onClick={() => void act("suspended")} className="h-11 rounded-full border border-[#ffb4ab] px-4 text-sm font-semibold text-[#ffb4ab]">
            Suspend
          </button>
        )}
      </div>
      {app.role === "rider" && app.status !== "pending" && <RiderHistory rides={rides} />}
    </article>
  );
}

const VEHICLE: Record<string, string> = {
  car: "Car",
  bike_scooter: "Bike or scooter",
  none: "No vehicle yet",
};

function PartnerLeadRow({ lead }: { lead: AdminPartnerLead }) {
  const router = useRouter();
  const [notes, setNotes] = useState(lead.admin_notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(status: "approved" | "rejected" | "pending") {
    if (status === "rejected" && notes.trim().length < 2) {
      setError("Write a short reason before rejecting.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await reviewPartnerApplication(lead.id, status, notes);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  return (
    <article className="card-surface flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{lead.full_name}</h3>
          <p className="text-sm text-white/70">{lead.phone} · {lead.area}</p>
          <p className="text-sm text-white/60">
            {VEHICLE[lead.vehicle_type] ?? lead.vehicle_type} · {lead.commitment === "full_time" ? "Full time" : "Part time"}
          </p>
        </div>
        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${CHIP[lead.status]}`}>{lead.status}</span>
      </div>
      {lead.note && <p className="text-sm text-white/70">{lead.note}</p>}
      <p className="text-xs text-white/45">
        Approving this recruitment lead does not create a login and does not let her go online. She still needs an approved in-app rider application.
      </p>
      <input
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        maxLength={500}
        placeholder="Note (required to reject)"
        aria-label={`Note for ${lead.full_name}`}
        className="w-full rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-2 text-sm"
      />
      {error && <p className="text-sm text-[#ffb4ab]" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {lead.status !== "approved" && (
          <button type="button" disabled={busy} onClick={() => void act("approved")} className="btn btn-primary h-11 min-h-11 px-4 text-sm">
            {busy ? "Saving…" : "Approve lead"}
          </button>
        )}
        {lead.status !== "rejected" && (
          <button type="button" disabled={busy} onClick={() => void act("rejected")} className="btn btn-danger h-11 min-h-11 px-4 text-sm">
            Reject lead
          </button>
        )}
      </div>
    </article>
  );
}

type QueuedRide = { id: string; pickup_text: string; drop_text: string | null; scheduled_at: string | null; created_at: string; passenger?: string; kind?: string; fare?: number | null; hire_hours?: number | null };
type ApprovedCaptain = { user_id: string; full_name: string };

/** The in-app alert for a booking that still has no captain close to pickup. */
function UrgencyBadge({ ride }: { ride: QueuedRide }) {
  const urgency = bookingUrgency(ride);
  if (!urgency) return null;
  return <span className="ml-1 rounded-full bg-[#ffeef3] px-2 py-0.5 text-xs font-bold text-[#a82144]">{urgency}</span>;
}

function bookingUrgency(ride: QueuedRide) {
  if (!ride.scheduled_at) return null;
  if (pickupPassed({ kind: "scheduled", status: "requested", scheduled_at: ride.scheduled_at })) return "Pickup time passed";
  return new Date(ride.scheduled_at).getTime() - Date.now() <= 2 * 60 * 60 * 1000 ? "Pickup within 2 hours" : null;
}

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
    <form data-ride={ride.id} className={`card-surface flex flex-wrap items-end gap-3 p-4 ${hire ? "border-2 border-[#ffa95c]" : ""}`} onSubmit={async (event) => {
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
          <UrgencyBadge ride={ride} />
        </p>
        <p className="text-sm text-secondary">{ride.pickup_text}{ride.drop_text ? ` → ${ride.drop_text}` : ""}</p>
        <p className="text-sm text-secondary">{ride.scheduled_at ? new Date(ride.scheduled_at).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "Ride now"}</p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Available approved rider
        <select className="rounded-lg border border-surface-border bg-surface p-2" value={captain} onChange={(event) => setCaptain(event.target.value)} disabled={busy}>
          <option value="">{captains.length ? "Select a rider" : "No rider available"}</option>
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
  rides,
  partners,
  partnerNote,
  queue,
  captains,
  assignmentError,
  events,
  eventsMissing,
}: {
  applications: AdminGoApplication[];
  rides: AdminGoRide[];
  partners: AdminPartnerLead[];
  partnerNote: string | null;
  queue: QueuedRide[];
  captains: ApprovedCaptain[];
  assignmentError: string | null;
  events: AdminRideEvent[];
  eventsMissing: boolean;
}) {
  const router = useRouter();
  const [role, setRole] = useState<Role>("rider");
  const [filter, setFilter] = useState<Filter>("approved");
  const [query, setQuery] = useState("");
  const riders = applications.filter((a) => a.role === "rider");
  const passengers = applications.filter((a) => a.role === "passenger");
  const scoped = role === "rider" ? riders : passengers;
  const counts = {
    pending: scoped.filter((a) => a.status === "pending").length,
    approved: scoped.filter((a) => a.status === "approved").length,
    rejected: scoped.filter((a) => a.status === "rejected").length,
    suspended: scoped.filter((a) => a.status === "suspended").length,
  };
  const liveRides = rides.filter((r) => r.status === "requested" || r.status === "accepted" || r.status === "in_progress").length;
  const q = query.trim().toLowerCase();
  const shown = scoped.filter(
    (a) =>
      a.status === filter &&
      (!q || [a.full_name, a.profile?.full_name, a.bike_plate, a.bike_brand, a.bike_model, a.bike_chassis, a.license_number].some((v) => v?.toLowerCase().includes(q)))
  );
  const ridesByRider = new Map<string, AdminGoRide[]>();
  for (const ride of rides) {
    if (!ride.rider_id) continue;
    const list = ridesByRider.get(ride.rider_id) ?? [];
    list.push(ride);
    ridesByRider.set(ride.rider_id, list);
  }

  const pendingRiders = riders.filter((a) => a.status === "pending");
  const pendingPartners = partners.filter((lead) => lead.status === "pending");
  const reviewedPartners = partners.filter((lead) => lead.status !== "pending");

  // Pre-bookings stay with riders for 30 minutes; everything else unassigned is the admin's now.
  const asRequest = (ride: QueuedRide) => ({ kind: (ride.kind ?? "scheduled") as GoRideKind, status: "requested" as const, scheduled_at: ride.scheduled_at, created_at: ride.created_at });
  const withRiders = queue.filter((ride) => openToRiders(asRequest(ride)));
  const toAssign = queue.filter((ride) => !openToRiders(asRequest(ride)));

  useFocusRide(toAssign.length);

  // Reload every minute so bookings move into Assign Rider without a manual refresh.
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 60000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <div className="flex flex-col gap-8">
      <PushToggle />
      <nav aria-label="Sections on this page" className="flex flex-wrap gap-2">
        {[
          ["#captains", `Rider approvals (${pendingRiders.length})`],
          ["#upcoming", "Upcoming bookings"],
          ["#unassigned", `Assign Rider (${toAssign.length})`],
          ["#cancellations", "Cancellations"],
          ["#commission", "Commission records"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-full border border-surface-border bg-surface-container-lowest px-4 py-2 text-sm font-semibold">{label}</a>
        ))}
      </nav>
      {toAssign.length > 0 && (
        <a href="#unassigned" role="alert" className="rounded-2xl border border-[#a82144] bg-[#ffeef3] p-4 font-semibold text-[#a82144]">
          {toAssign.length} {toAssign.length === 1 ? "booking needs" : "bookings need"} a rider assigned.
        </a>
      )}
      <section id="queue" className="flex flex-col gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ffb95f]">One queue</p>
          <h2 className="text-xl font-bold text-[#e4e1e9]">Waiting for a decision</h2>
          <p className="text-sm text-white/65">
            Approve or reject captains who want to ride and partner leads. Passengers can book as soon as their membership is approved. A rejection needs a short reason. The member gets an in-app notification.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[
            { href: "#captains", label: "Captains to ride", value: pendingRiders.length },
            { href: "#partners", label: "Partner leads", value: pendingPartners.length },
          ].map((card) => (
            <a key={card.href} href={card.href} className="card-surface p-4">
              <p className="font-display-lg text-[30px] font-bold">{card.value}</p>
              <p className="font-label-caps text-[10px] text-tertiary">{card.label.toUpperCase()}</p>
            </a>
          ))}
        </div>
      </section>

      <section id="captains" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Rider approvals ({pendingRiders.length})</h2>
        <p className="text-sm text-white/60">Review the selfie, NID and driving licence. Approve only when the applicant meets the women-only policy and the identity documents match.</p>
        {pendingRiders.map((app) => (
          <VerificationRow key={app.id} app={app} rides={ridesByRider.get(app.user_id) ?? []} />
        ))}
        {pendingRiders.length === 0 && <p className="card-surface p-6 text-center text-sm text-white/60">No captain applications waiting.</p>}
      </section>

      <BookingSections rides={rides} events={events} eventsMissing={eventsMissing} riders={riders}>
        <section id="unassigned" className="flex flex-col gap-3">
          <h2 className="text-lg font-bold">Assign Rider ({toAssign.length})</h2>
          {withRiders.map((ride) => (
            <p key={ride.id} className="card-surface p-3 text-sm text-secondary">
              {ride.passenger || "Passenger"} · {ride.pickup_text}: still open to riders for {acceptMinutesLeft(asRequest(ride))} min.
            </p>
          ))}
          {assignmentError ? <p role="alert" className="text-error">{assignmentError}</p> :
            toAssign.length ? toAssign.map((ride) => {
              const busy = busyRiderIds(rides, ride.scheduled_at);
              return <RideAssignment key={ride.id} ride={ride} captains={captains.filter((c) => !busy.has(c.user_id))} />;
            }) :
              <p className="card-surface p-4 text-secondary">No booking is waiting for you to assign a rider.</p>}
        </section>
      </BookingSections>

      <section id="partners" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Partner leads ({pendingPartners.length})</h2>
        <p className="text-sm text-white/60">Leads from /partner. Approving a lead does not create a login. If she already has a SheRides account on that mobile number, she is notified.</p>
        {partnerNote ? (
          <p className="card-surface p-4 text-sm text-error" role="alert">
            Partner review is not available yet. Apply supabase/migrations/20261116030000_partner_review_and_ride_extras.sql. {partnerNote}
          </p>
        ) : pendingPartners.length === 0 ? (
          <p className="card-surface p-6 text-center text-sm text-white/60">No partner leads waiting.</p>
        ) : (
          pendingPartners.map((lead) => <PartnerLeadRow key={lead.id} lead={lead} />)
        )}
      </section>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Riders waiting", value: pendingRiders.length, icon: "hourglass_top" },
          { label: "Approved riders", value: riders.filter((a) => a.status === "approved").length, icon: "sports_motorsports" },
          { label: "Suspended riders", value: riders.filter((a) => a.status === "suspended").length, icon: "block" },
          { label: "Live rides", value: liveRides, icon: "two_wheeler" },
        ].map((s) => (
          <div key={s.label} className="card-surface p-4">
            <Icon name={s.icon} className="text-accent-magenta" />
            <p className="font-display-lg text-[30px] font-bold">{s.value}</p>
            <p className="font-label-caps text-[10px] text-tertiary">{s.label.toUpperCase()}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div role="tablist" aria-label="Who to review" className="inline-flex rounded-full border border-surface-border bg-surface-container-lowest p-1 self-start">
          {(["rider"] as Role[]).map((r) => {
            const waiting = (r === "rider" ? riders : passengers).filter((a) => a.status === "pending").length;
            return (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={role === r}
                onClick={() => setRole(r)}
                className={`h-10 px-5 rounded-full font-label-lg text-sm ${role === r ? "bg-accent-magenta text-white" : "text-secondary"}`}
              >
                {r === "rider" ? "Riders" : "Passenger ID checks"}
                {waiting > 0 ? ` (${waiting})` : ""}
              </button>
            );
          })}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, bike plate, licence"
          aria-label="Search riders"
          className="flex-1 h-12 bg-surface-container-lowest border border-surface-border rounded-full px-5 font-body-sm"
        />
      </div>

      <nav className="flex gap-2 overflow-x-auto hide-scrollbar">
        {(["approved", "rejected", "suspended"] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`h-10 px-4 rounded-full font-label-lg text-sm capitalize whitespace-nowrap border ${
              filter === f ? "bg-accent-magenta text-white border-accent-magenta" : "border-surface-border bg-surface-container-lowest"
            }`}
          >
            {f === "rejected" ? "needs resubmission" : f} ({counts[f]})
          </button>
        ))}
      </nav>

      <section className="flex flex-col gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ffb95f]">History</p>
          <h2 className="text-xl font-bold text-[#e4e1e9]">Already reviewed</h2>
          <p className="text-sm text-white/60">Search approved, rejected, and suspended applications. New decisions are made in the queue above.</p>
        </div>
        <div className="flex flex-col gap-3">
          {shown.map((app) => (
            <VerificationRow key={app.id} app={app} rides={ridesByRider.get(app.user_id) ?? []} />
          ))}
        </div>
        {!shown.length && <p className="rounded-2xl bg-[#1f1f24] p-8 text-center text-sm text-white/60">No {role === "rider" ? "rider" : "passenger"} applications in this list.</p>}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Reviewed partner leads</h2>
        {reviewedPartners.length === 0 ? (
          <p className="card-surface p-6 text-center text-sm text-white/60">No partner leads have been decided yet.</p>
        ) : (
          reviewedPartners.map((lead) => <PartnerLeadRow key={lead.id} lead={lead} />)
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Live rides</h2>
        {rides
          .filter((ride) => ride.status === "requested" || ride.status === "accepted" || ride.status === "in_progress")
          .map((ride) => (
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
                    if (!window.confirm("Cancel this booking? Both sides will be notified.")) return;
                    const result = await adminCancelGoRide(ride.id);
                    if (result.error) window.alert(result.error);
                    else router.refresh();
                  }}
                  className="self-end h-9 rounded-lg border border-error px-4 text-sm font-semibold text-error"
                >
                  Cancel ride
                </button>
              )}
            </article>
          ))}
        {!rides.some((ride) => ride.status === "requested" || ride.status === "accepted" || ride.status === "in_progress") && (
          <p className="card-surface p-6 text-center text-sm text-secondary">No live rides.</p>
        )}
      </section>
    </div>
  );
}
