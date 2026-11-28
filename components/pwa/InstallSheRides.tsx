"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { brandAssetPath } from "@/lib/brand-assets";
import { installContext, type InstallContext } from "@/lib/install-context";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PromptWindow = Window & { __sheridesBIP?: BeforeInstallPromptEvent };

// The QR code encodes SHARE_URL. Change both together.
const SHARE_URL = "https://sherides.online/install";
const SITE_URL = "https://sherides.online/";

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="install-step">
      <span className="install-step-n">{n}</span>
      <span>{children}</span>
    </li>
  );
}

export function InstallSheRides() {
  // null until the page runs in the browser; the server copy then stays useful without JavaScript.
  const [context, setContext] = useState<InstallContext | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const stepsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const matches = (query: string) => Boolean(window.matchMedia?.(query).matches);
    setContext(installContext({
      userAgent: navigator.userAgent || "",
      maxTouchPoints: navigator.maxTouchPoints || 0,
      touchOnly: matches("(hover: none) and (pointer: coarse)"),
    }));
    setStandalone(matches("(display-mode: standalone)") || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    setCanShare(typeof navigator.share === "function");
    // The root layout keeps a prompt that fired before this component was ready.
    const queued = (window as PromptWindow).__sheridesBIP;
    if (queued) setPrompt(queued);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    // A prompt event can only be used once.
    const holder = window as PromptWindow;
    if (holder.__sheridesBIP === prompt) delete holder.__sheridesBIP;
    setInstalling(true);
    setNote(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      else setNote("Install বাতিল হয়েছে। SheRides ব্রাউজারেই চলবে। পরে মেনু থেকে আবার চেষ্টা করতে পারবেন।");
    } catch {
      setNote("Install-এর বক্স খোলেনি। নিচের ধাপ দেখুন, অথবা ব্রাউজারেই SheRides চালান।");
    } finally {
      setPrompt(null);
      setInstalling(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(SHARE_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setNote(`কপি করা গেল না। লিংকটি চেপে ধরে কপি করুন: ${SHARE_URL}`);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "SheRides", text: "SheRides — নারীদের জন্য নারীদের রাইড", url: SHARE_URL });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if ((error as Error)?.name !== "AbortError") await copy();
    }
  }

  const done = standalone || installed;
  const desktop = context?.platform === "desktop";
  const ios = context?.platform === "ios";
  const inApp = Boolean(context?.inApp);
  const canPrompt = Boolean(prompt) && !done;
  const showSteps = !done && !canPrompt && !installing && !inApp && !desktop;

  return (
    <main className="public-app install-page">
      <div className={`public-panel install-panel ${desktop ? "install-panel-desktop" : ""}`}>
        <div className="install-hero">
          <Logo variant="lockup" tone="light" height={120} priority />
        </div>

        <h1 className="install-title">SheRides ফোনে রাখুন</h1>
        <p className="install-sub">হোম স্ক্রিনে যোগ করুন, অথবা এখনই ব্রাউজারে ব্যবহার করুন। Play Store লাগবে না।</p>

        {done && (
          <section className="install-card install-done" role="status">
            <Icon name="check_circle" size={28} filled />
            <p className="font-bold">{installed ? "SheRides install হয়ে গেছে। হোম স্ক্রিনে আইকন খুঁজুন।" : "আপনি SheRides অ্যাপের ভেতরেই আছেন।"}</p>
          </section>
        )}

        {(canPrompt || installing) && (
          <button type="button" onClick={() => void install()} disabled={installing} className="public-action public-mint install-main">
            <span className="public-action-icon public-icon-mint"><Icon name="install_mobile" size={22} /></span>
            {installing ? "Install চালু হচ্ছে…" : "Install SheRides"}
          </button>
        )}

        {/* Always present, in every state: using SheRides never depends on installing it. */}
        <a href={SITE_URL} className="public-action public-violet w-full install-browser">ব্রাউজারে SheRides চালান</a>

        {note && <p className="install-note" role="status">{note}</p>}

        {!done && inApp && !canPrompt && (
          <section className="install-card install-warn">
            <p className="font-bold">এই অ্যাপের ভেতর থেকে install নাও হতে পারে</p>
            <ol className="install-steps">
              <Step n={1}>নিচের <b>লিংক কপি করুন</b> চাপুন</Step>
              <Step n={2}>ফোনের সাধারণ ব্রাউজার খুলে ঠিকানার ঘরে লিংকটি পেস্ট করুন। অথবা এই স্ক্রিনের <b>⋮</b> / <b>⋯</b> মেনুতে <b>Open in browser</b> থাকলে সেটি চাপুন</Step>
              <Step n={3}>ব্রাউজারে খোলার পর সেখানকার ধাপ অনুযায়ী install করুন</Step>
            </ol>
          </section>
        )}

        {showSteps && (
          <section className="install-card" ref={stepsRef}>
            {ios ? (
              <>
                <p className="install-card-title"><Icon name="phone_iphone" size={20} /> iPhone / iPad</p>
                {!context?.iosSafari && <p className="install-note">অপশনটি না পেলে লিংক কপি করে <b>Safari</b>-তে খুলুন।</p>}
                <ol className="install-steps">
                  <Step n={1}><b>Share</b> বাটন <span className="install-key"><Icon name="ios_share" size={16} /></span> চাপুন</Step>
                  <Step n={2}>স্ক্রল করে <b>Add to Home Screen</b> <span className="install-key"><Icon name="add_box" size={16} /></span> চাপুন</Step>
                  <Step n={3}><b>Add</b> চাপুন</Step>
                </ol>
              </>
            ) : (
              <>
                <p className="install-card-title"><Icon name="add_box" size={20} /> হোম স্ক্রিনে যোগ করবেন যেভাবে</p>
                <ol className="install-steps">
                  <Step n={1}>ব্রাউজারের মেনু খুলুন (<b>⋮</b> বা <b>≡</b>, উপরে অথবা নিচে)</Step>
                  <Step n={2}><b>Install app</b> অথবা <b>Add to Home screen</b> চাপুন</Step>
                  <Step n={3}><b>Install</b> / <b>Add</b> চাপুন</Step>
                </ol>
                <p className="install-note">মেনুতে এই অপশন না থাকলে সমস্যা নেই — উপরের বাটনে ব্রাউজারেই SheRides চালান।</p>
              </>
            )}
          </section>
        )}

        {desktop && (
          <section className="install-card install-qr">
            {/* Served as supplied (unoptimized), so the pattern is not recompressed. */}
            <Image src={`${brandAssetPath}/SheRides-Mobile-QR.png`} alt="QR code: sherides.online/install" width={280} height={326} unoptimized />
            <div>
              <p className="install-card-title">ফোনের ক্যামেরা দিয়ে স্ক্যান করুন</p>
              <p className="install-note">অথবা লিংকটি খুলুন:</p>
              <a className="install-url" href={SHARE_URL}>sherides.online/install</a>
            </div>
          </section>
        )}

        <div className="install-share">
          {!desktop && <a className="install-url" href={SHARE_URL}>sherides.online/install</a>}
          <button type="button" onClick={() => void copy()} className="public-action public-light w-full">
            <Icon name={copied ? "check" : "content_copy"} size={20} /> {copied ? "লিংক কপি হয়েছে" : "লিংক কপি করুন"}
          </button>
          {canShare && (
            <button type="button" onClick={() => void share()} className="public-action public-light w-full">
              <Icon name="share" size={20} /> লিংক শেয়ার করুন
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
