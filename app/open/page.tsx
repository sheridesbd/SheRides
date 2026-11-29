"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LoginPanel } from "@/components/auth/LoginPanel";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";
import "@/components/public-app/public-app.css";

/** Where a tapped phone notification lands: sign in if needed, then the booking it is about. */
function OpenNotification() {
  const id = useSearchParams().get("n") ?? "";
  const { user, loading } = useAuth();
  const router = useRouter();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!user) return;
    const supabase = createClient();
    if (!supabase || !/^[0-9a-f-]{36}$/i.test(id)) {
      setMissing(true);
      return;
    }
    void (async () => {
      // Row-level security returns only the signed-in member's own notification.
      const { data } = await supabase.from("notifications").select("href").eq("id", id).maybeSingle();
      const href = data?.href as string | undefined;
      if (!href || !href.startsWith("/") || href.startsWith("//")) {
        setMissing(true);
        return;
      }
      await supabase.rpc("mark_inbox_read", { p_id: id });
      router.replace(href);
    })();
  }, [id, router, user]);

  return (
    <main className="public-app">
      <div className="public-panel">
        {loading ? <p role="status">Loading…</p>
          : !user ? <LoginPanel flow="ride" returnTo={`/open?n=${encodeURIComponent(id)}`} />
          : missing ? <p>এই আপডেটটি এই অ্যাকাউন্টে পাওয়া যায়নি। <Link className="underline" href="/notifications">সব আপডেট দেখুন</Link></p>
          : <p role="status">খোলা হচ্ছে…</p>}
      </div>
    </main>
  );
}

export default function OpenPage() {
  return <Suspense><OpenNotification /></Suspense>;
}
