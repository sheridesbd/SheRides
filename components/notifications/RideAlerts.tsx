"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { claimAlert } from "@/lib/alert-claim";
import { useInboxNotifications, type InboxNotification } from "@/lib/notifications";

/** Shows new ride updates on whatever SheRides screen is open, and what was missed since last time. */
export function RideAlerts() {
  const { items, loadedFor, refresh, markRead } = useInboxNotifications();
  const [shown, setShown] = useState<InboxNotification | null>(null);
  const [missed, setMissed] = useState(0);
  const seen = useRef<{ user: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    const onRefresh = () => void refresh();
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "sherides-refresh") onRefresh();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    window.addEventListener("online", onRefresh);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      window.removeEventListener("online", onRefresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!loadedFor) return;
    const unread = items.filter((item) => item.unread);
    if (seen.current?.user !== loadedFor) {
      // First look after opening: summarise what arrived while away.
      seen.current = { user: loadedFor, ids: new Set(items.map((item) => item.id)) };
      setShown(null);
      setMissed(unread.length);
      return;
    }
    // A hidden tab leaves it unclaimed, so the tab being looked at (or this one later) shows it.
    if (document.visibilityState !== "visible") return;
    const ids = seen.current.ids;
    const fresh = unread.find((item) => !ids.has(item.id));
    items.forEach((item) => ids.add(item.id));
    if (fresh) {
      void claimAlert(`toast:${fresh.id}`).then((mine) => {
        if (mine) setShown(fresh);
      });
    }
  }, [items, loadedFor]);

  if (!shown && !missed) return null;
  const close = () => {
    setShown(null);
    setMissed(0);
  };
  return (
    <div role="status" lang="bn" className="fixed inset-x-3 bottom-3 z-[90] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-[#e4d8ff] bg-white p-3 text-sm text-[#251b3a] shadow-xl">
      <p className="min-w-0 flex-1 font-semibold">{shown ? shown.body : `আপনার ${missed.toLocaleString("bn-BD")}টি না-পড়া আপডেট আছে।`}</p>
      <Link
        href={shown ? shown.href : "/notifications"}
        onClick={() => {
          if (shown) void markRead(shown.id);
          close();
        }}
        className="inline-flex min-h-11 items-center rounded-full bg-[#7044f5] px-4 font-bold text-white"
      >
        দেখুন
      </Link>
      <button type="button" onClick={close} aria-label="বন্ধ করুন" className="min-h-11 min-w-11 text-lg font-bold">×</button>
    </div>
  );
}
