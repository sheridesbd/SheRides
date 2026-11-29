"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push";

/** Per browser: a phone and a laptop are switched on separately. Permission is asked only on tap. */
export function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void pushState().then(setState).catch(() => setState("unsupported"));
  }, []);

  async function run(action: () => Promise<PushState>) {
    setBusy(true);
    setFailed(false);
    try {
      setState(await action());
    } catch (error) {
      console.warn("Push setup failed:", error instanceof Error ? error.message : error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff(): Promise<PushState> {
    await disablePush();
    return "off";
  }

  if (!state || state === "unconfigured") return null;
  return (
    <div className="rounded-2xl border border-[#e4d8ff] bg-white p-3 text-sm text-[#251b3a]" lang="bn">
      {state === "off" && (
        <button type="button" disabled={busy} onClick={() => void run(enablePush)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#7044f5] px-4 font-bold text-white">
          <Icon name="notifications" size={20} /> {busy ? "চালু হচ্ছে…" : "নোটিফিকেশন চালু করুন"}
        </button>
      )}
      {state === "on" && (
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold">এই ডিভাইসে নোটিফিকেশন চালু আছে।</p>
          <button type="button" disabled={busy} onClick={() => void run(turnOff)} className="min-h-11 font-bold text-[#7044f5] underline">
            বন্ধ করুন
          </button>
        </div>
      )}
      {state === "denied" && <p>নোটিফিকেশনের অনুমতি বন্ধ করা আছে। ব্রাউজারের সাইট সেটিংস থেকে চালু করতে পারবেন। আপডেটগুলো SheRides খুললেই দেখবেন।</p>}
      {state === "unsupported" && <p>এই ব্রাউজারে ফোনের নোটিফিকেশন পাওয়া যাচ্ছে না। আপডেটগুলো SheRides খুললেই দেখবেন।</p>}
      {state === "ios-needs-home-screen" && (
        <p>iPhone-এ নোটিফিকেশন পেতে আগে SheRides হোম স্ক্রিনে যোগ করুন (<b>Share → Add to Home Screen</b>), তারপর সেই আইকন থেকে খুলে চালু করুন।</p>
      )}
      {failed && <p className="mt-2 text-[#a82144]" role="alert">করা গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।</p>}
    </div>
  );
}
