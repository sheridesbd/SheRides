"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { PassengerJoin, RiderJoin } from "@/components/auth/JoinForms";
import { MemberLogin } from "@/components/auth/MemberAccess";
import { ApplyForm } from "@/components/go/ApplyForm";
import { GoHub } from "@/components/go/GoHub";
import { RideDetails } from "@/components/go/RideDetails";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";
import "./public-app.css";

export function PublicApp() {
  const params = useSearchParams();
  const { user, loading, refreshUser, signOut } = useAuth();
  const flow = params.get("flow");
  const step = params.get("step");
  const trip = params.get("trip");
  const validTrip = trip && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trip);
  const router = useRouter();
  const wantsHome = params.get("home") === "1";
  const staff = ["admin", "moderator"].includes(String(user?.role ?? ""));
  // Like Uber: once she is in, opening the app goes straight to work.
  // Captain → Rider Mode (ride requests). Passenger → where from / where to.
  const autoOpen = !flow && !wantsHome && Boolean(user) && !staff;
  useEffect(() => {
    if (!autoOpen || !user) return;
    let gone = false;
    void (async () => {
      const supabase = createClient();
      const { data } = supabase
        ? await supabase.from("go_applications").select("status").eq("user_id", user.id).eq("role", "rider").maybeSingle()
        : { data: null };
      if (!gone) router.replace(data && data.status !== "rejected" ? "/?flow=partner" : "/?flow=ride");
    })();
    return () => { gone = true; };
  }, [autoOpen, user, router]);

  if (!flow && (loading || autoOpen)) {
    return (
      <main className="public-app public-app-home">
        <div className="public-entry">
          <Logo variant="lockup" tone="light" height={160} priority className="public-hero-logo" />
          <p role="status" className="mt-4 text-center text-sm">SheRides খুলছে…</p>
        </div>
      </main>
    );
  }

  if (flow === "login") {
    return (
      <main className="public-app">
        <div className="public-panel">
          <Link className="public-back" href="/"><Icon name="arrow_back" size={18} /> Back</Link>
          {loading ? <p role="status">Loading…</p> : user ? <p>আপনি ঢুকে আছেন। <Link href="/" className="font-semibold text-[#7044f5]">SheRides খুলুন</Link></p> : <MemberLogin />}
        </div>
      </main>
    );
  }

  if (flow !== "partner" && flow !== "ride") {
    return (
      <main className="public-app public-app-home">
        <div className="public-entry">
          <div className="public-hero" aria-hidden="true">
            <span className="public-hero-arch" />
            <span className="public-hero-dot public-hero-dot-pink" />
            <span className="public-hero-dot public-hero-dot-aqua" />
            <Logo variant="lockup" tone="light" height={196} priority className="public-hero-logo" />
          </div>
          <h1 className="sr-only">SheRides</h1>
          <Link className="public-action public-light" href="/?flow=partner">
            <span className="public-action-icon public-icon-violet"><Icon name="two_wheeler" size={22} /></span>
            Become a Partner
          </Link>
          <Link className="public-action public-mint" href="/?flow=ride">
            <span className="public-action-icon public-icon-mint"><Icon name="location_on" size={22} /></span>
            Take a Ride
          </Link>
          <Link className="mt-2 text-center text-sm font-semibold text-[#7044f5]" href="/?flow=login">আগে থেকে account আছে? Login</Link>
        </div>
      </main>
    );
  }

  const hubHref = `/?flow=${flow}`;
  const approved = user?.verified || user?.role === "admin";
  const back = step || trip ? hubHref : user ? "/?home=1" : "/";
  return (
    <main className="public-app">
      <div className={`public-panel ${approved && flow === "partner" && !step && !trip ? "public-panel-wide" : ""}`}>
        <Link className="public-back" href={back}><Icon name="arrow_back" size={18} /> Back</Link>
        {loading ? <p role="status">Loading…</p> : !user ? (
          flow === "partner" ? <RiderJoin /> : <PassengerJoin />
        ) : !approved && flow === "partner" ? (
          step === "apply" ? <ApplyForm key="rider" role="rider" /> : <GoHub key={`partner:${params.get("submitted") ?? ""}`} flow="partner" />
        ) : !approved ? (
          <section>
            <h1 className="text-2xl font-bold">আবেদন জমা হয়েছে</h1>
            <p className="my-4">অ্যাডমিন অনুমোদনের অপেক্ষায় আছে। অনুমোদন হলে আপনি এখান থেকেই ride book করতে পারবেন।</p>
            <button className="public-action public-mint" type="button" onClick={() => void refreshUser()}>Check approval status</button>
            <button className="public-back ml-2" type="button" onClick={() => void signOut()}>Sign out</button>
            <p className="mt-4 text-sm">আগে থেকে approved account আছে? <button type="button" className="font-semibold text-[#7044f5]" onClick={() => void signOut().then(() => window.location.replace("/?flow=login"))}>সেই account-এ Login করুন</button></p>
          </section>
        ) : validTrip ? <RideDetails key={trip} id={trip} /> : step === "apply" ? (
          <ApplyForm key={flow} role={flow === "partner" ? "rider" : "passenger"} />
        ) : (
          <GoHub key={`${flow}:${params.get("submitted") ?? ""}`} flow={flow} />
        )}
      </div>
    </main>
  );
}
