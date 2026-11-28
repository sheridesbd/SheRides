import assert from "node:assert/strict";
import test from "node:test";
import { installContext } from "./install-context";

const android = (extra: string) => `Mozilla/5.0 (Linux; Android 14; ${extra}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36`;
const read = (userAgent: string, touchOnly = true, maxTouchPoints = 5) => installContext({ userAgent, touchOnly, maxTouchPoints });

test("any phone browser is a normal browser, whatever its brand", () => {
  for (const ua of [
    android("V2420) VivoBrowser/14.0"),
    android("SM-A075F) SamsungBrowser/27.0"),
    android("Walton Primo H10"),
    android("Infinix X6853"),
    android("TECNO KM4"),
    android("RMX3890) HeyTapBrowser/45.0"),
  ]) {
    assert.deepEqual(read(ua), { platform: "android", inApp: false, iosSafari: false }, ua);
  }
});

test("in-app browsers are recognised", () => {
  for (const tail of ["[FB_IAB/FB4A;FBAV/450.0]", "[FB_IAB/Orca-Android;FBAV/440.0;] Messenger", "Instagram 300.0", "Line/13.1.0", "imoAndroid/2024"]) {
    assert.equal(read(`${android("V2420")} ${tail}`).inApp, true, tail);
  }
});

test("iPhone Safari and other iPhone browsers", () => {
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.deepEqual(read(safari), { platform: "ios", inApp: false, iosSafari: true });
  assert.equal(read(safari.replace("Version/18.0", "CriOS/130.0")).iosSafari, false);
  assert.equal(read("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS]").inApp, true);
});

test("a phone in desktop-site mode is not treated as a computer", () => {
  const linux = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  assert.equal(read(linux, true).platform, "other-mobile");
  assert.equal(read(linux, false, 0).platform, "desktop");
});
