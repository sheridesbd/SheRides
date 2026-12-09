"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { RideDeck } from "@/components/go/BookRide";
import { RiderMode } from "@/components/go/RiderMode";
import { RiderStart } from "@/components/auth/DeviceStart";
import { RiderPhonePrompt } from "@/components/go/RiderPhonePrompt";
import { PasswordCard } from "@/components/auth/MemberAccess";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import {
  RIDE_STATUS_LABEL,
  goErrorMessage,
  type GoApplication,
  type GoRide,
  type GoRole,
} from "@/lib/go";
import { createClient } from "@/lib/supabase/client";


const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-600",
  approved: "bg-green-600/15 text-green-600",
  rejected: "bg-red-500/15 text-red-500",
  suspended: "bg-red-500/15 text-red-500",
};

function ApplyCard({ role, app }: { role: GoRole; app: GoApplication | undefined }) {
  const rider = role === "rider";
  const status = app?.status;
  return (
    <div className="card-surface p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#8b7cf8] to-[#14b8c4] text-white flex items-center justify-center">
          <Icon name={rider ? "sports_motorsports" : "hail"} filled />
        </span>
        <div className="flex-1">
          <h3 className="font-headline-md text-[20px] font-bold">{rider ? "Become a rider" : "Book rides"}</h3>
          <p className="font-body-sm text-secondary">{rider ? "Earn by giving rides to women" : "Safe rides with women riders"}</p>
        </div>
        {status && <span className={`px-3 py-1 rounded-full font-label-lg text-xs capitalize ${STATUS_STYLE[status]}`}>{status}</span>}
      </div>
      {status === "pending" && (
        <div className="rounded-2xl border border-[#ffb95f]/40 bg-[#1a1a24] p-4 text-[#e4e1e9]" role="status">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ffb95f]">{rider ? "CAPTAIN REVIEW" : "BOOKING REVIEW"}</p>
          <p className="mt-1 text-base font-bold">{rider ? "An admin is reviewing your captain application" : "An admin needs to approve booking"}</p>
          <p className="mt-2 text-sm text-white/70">
            {rider
              ? "You can go online after this is approved."
              : "You can book after this is approved."}
          </p>
        </div>
      )}
      {(status === "rejected" || status === "suspended") && app?.admin_notes && (
        <p className="font-body-sm text-error">Admin note: {app.admin_notes}</p>
      )}
      {(!status || status === "rejected") && (
        <Link href={`/?flow=${rider ? "partner" : "ride"}&step=apply`} className="btn btn-primary">
          <Icon name="verified_user" size={20} />
          {status === "rejected" ? "Fix and resubmit" : rider ? "Apply as rider" : "Get verified"}
        </Link>
      )}
    </div>
  );
}

export function GoHub({ flow }: { flow: "partner" | "ride" }) {
  const params = useSearchParams();
  const { user } = useAuth();
  const [apps, setApps] = useState<GoApplication[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<GoRide | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    if (!supabase || !user) return;
    const { data, error: loadError } = await supabase
      .from("go_applications")
      .select("id, user_id, role, status, admin_notes, created_at")
      .eq("user_id", user.id);
    if (loadError) {
      setError(goErrorMessage(loadError));
      setApps([]);
      return;
    }
    setApps((data ?? []) as GoApplication[]);
    const { data: current } = await supabase
      .from("go_rides")
      .select("*")
      .eq("passenger_id", user.id)
      .eq("kind", "now")
      .in("status", ["requested", "accepted", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setActive((current as GoRide | null) ?? null);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const rider = apps?.find((a) => a.role === "rider");
  const canRide = rider?.status === "approved";
  const tab = flow === "partner" ? "rider" : "book";
  const submitted = params.get("submitted");

  const notices = (
    <>
      {submitted === "passenger" && (
        <p className="card-surface p-4 font-body-sm flex items-center gap-2">
          <Icon name="task_alt" className="text-green-600" /> অ্যাকাউন্ট খোলা হয়েছে। এখনই রাইড বুক করতে পারেন।
        </p>
      )}
      {submitted && submitted !== "passenger" && (
        <p className="card-surface p-4 font-body-sm flex items-center gap-2">
          <Icon name="task_alt" className="text-green-600" /> আবেদন গ্রহণ হয়েছে। অ্যাডমিন অনুমোদন দিলে আপনি notification পাবেন।
        </p>
      )}
      {error && <p className="card-surface p-4 font-body-sm text-error">{error}</p>}
      {apps === null && <div className="skeleton h-40" />}
      {active && tab === "book" && (
        <Link href={`/?flow=ride&trip=${active.id}`} className="card-surface card-hover p-3 flex items-center gap-4 border-2 border-accent-magenta">
          <span className="w-3 h-3 rounded-full bg-accent-magenta animate-pulse" />
          <div className="flex-1 min-w-0">
            <p className="font-label-lg">Your ride: {RIDE_STATUS_LABEL[active.status]}</p>
            <p className="font-body-sm text-tertiary truncate">{active.pickup_text}</p>
          </div>
          <Icon name="chevron_right" />
        </Link>
      )}
    </>
  );

  if (tab === "rider") {
    return (
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-3 py-3 sm:px-4 sm:py-4">
        <h1 className="text-2xl font-bold">Rider Mode</h1>
        {notices}
        {apps && canRide && <RiderPhonePrompt />}
        {apps && canRide && <RiderMode />}
        {apps && canRide && <PasswordCard />}
        {apps && !canRide && (
          <section className="card-surface p-3 flex items-start gap-3" aria-label="bKash number locked">
            <Icon name="account_balance_wallet" />
            <div>
              <p className="font-label-lg">Your bKash number</p>
              <p className="font-body-sm text-secondary">Once your captain application is approved, you can add your personal bKash number here so passengers can send their fare to you.</p>
            </div>
          </section>
        )}
        {apps && !canRide && (rider ? <ApplyCard role="rider" app={rider} /> : <div className="card-surface p-4"><RiderStart /></div>)}
      </div>
    );
  }

  // Live Ride: any approved member can book straight away (no separate passenger verification).
  return (
    <RideDeck showForm={apps !== null}>
      <header className="sr-ride-hero">
        <div className="min-w-0">
          <p className="sr-ride-hero-chip"><Icon name="verified_user" size={14} /> 100% নারী captain</p>
          <h1>Live Ride</h1>
          <p>কোথায় যাবেন?</p>
        </div>
        <span className="sr-ride-hero-icon" aria-hidden="true"><Icon name="electric_moped" size={34} /></span>
      </header>
      {notices}
    </RideDeck>
  );
}
