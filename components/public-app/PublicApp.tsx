"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { useAuth } from "@/lib/auth-context";
import { HomeScreen } from "./HomeScreen";
import "./public-app.css";

// Each panel is its own download, so the home screen does not carry sign-in, booking and rider code.
const loading = () => <p role="status">Loading…</p>;
const LoginPanel = dynamic(() => import("@/components/auth/LoginPanel").then((m) => m.LoginPanel), { loading });
const SignupPanel = dynamic(() => import("@/components/auth/SignupPanel").then((m) => m.SignupPanel), { loading });
const ApplyForm = dynamic(() => import("@/components/go/ApplyForm").then((m) => m.ApplyForm), { loading });
const GoHub = dynamic(() => import("@/components/go/GoHub").then((m) => m.GoHub), { loading });
const RideDetails = dynamic(() => import("@/components/go/RideDetails").then((m) => m.RideDetails), { loading });

export function PublicApp() {
  const params = useSearchParams();
  const { user, loading, refreshUser, signOut } = useAuth();
  // Installed app (home-screen): first open asks for sign-up once; the session then stays on this phone.
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setInstalled(window.matchMedia("(display-mode: standalone)").matches || Boolean(nav.standalone));
  }, []);
  const flow = params.get("flow");
  const step = params.get("step");
  const trip = params.get("trip");
  const validTrip = trip && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trip);

  if (flow !== "partner" && flow !== "ride") return <HomeScreen installed={installed} />;

  const hubHref = `/?flow=${flow}`;
  const approved = user?.verified || user?.role === "admin";
  const back = step || trip ? hubHref : "/";
  const returnTo = validTrip ? `${hubHref}&trip=${trip}` : hubHref;
  return (
    <main className="public-app">
      <div className={`public-panel ${approved && flow === "partner" && !step && !trip ? "public-panel-wide" : ""}`}>
        <Link className="public-back" href={back}><Icon name="arrow_back" size={18} /> Back</Link>
        {loading ? <p role="status">Loading…</p> : !user ? (
          step === "signup" || (installed && step !== "login") ? (
            <>
              {installed && (
                <p className="install-card mb-4 text-sm" role="note">
                  <b>একবার Sign up করুন।</b> এরপর এই ফোনে SheRides খুললেই সরাসরি ঢুকে যাবেন — আর কখনো sign in লাগবে না।
                </p>
              )}
              <SignupPanel flow={flow} returnTo={returnTo} />
            </>
          ) : <LoginPanel flow={flow} returnTo={returnTo} />
        ) : !approved ? (
          <section>
            <h1 className="text-2xl font-bold">Waiting for admin approval</h1>
            <p className="my-4">Once your membership is approved, you can continue here.</p>
            <button className="public-action public-mint" type="button" onClick={() => void refreshUser()}>Check approval status</button>
            <button className="public-back ml-2" type="button" onClick={() => void signOut()}>Sign out</button>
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
