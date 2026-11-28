// What the install page needs to know about the current browser.
// Install support itself is decided by the browser's `beforeinstallprompt` event, never by brand or model.
export type Platform = "ios" | "android" | "other-mobile" | "desktop";

export type InstallContext = { platform: Platform; inApp: boolean; iosSafari: boolean };

// Apps that open links in their own window, where home-screen installation is usually not offered.
// Word boundaries matter: a plain "imo" also matches phone names such as "Walton Primo".
const IN_APP = /\b(FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|WhatsApp|Snapchat|musical_ly|BytedanceWebview|TikTok)|\bLine\/|\bimo(android|iphone)?\b/i;

export function installContext(input: { userAgent: string; maxTouchPoints: number; touchOnly: boolean }): InstallContext {
  const ua = input.userAgent;
  const iPadAsMac = input.maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(ua);
  const platform: Platform = /iPhone|iPad|iPod/i.test(ua) || iPadAsMac
    ? "ios"
    : /Android/i.test(ua)
      ? "android"
      // A phone browser set to "desktop site" hides its name but is still a touch screen.
      : input.touchOnly
        ? "other-mobile"
        : "desktop";
  const inApp = IN_APP.test(ua);
  const iosSafari = platform === "ios" && !inApp && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA/i.test(ua);
  return { platform, inApp, iosSafari };
}
