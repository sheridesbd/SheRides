/**
 * The member's own mobile number, kept on this phone after she first gets in.
 * If her session is ever lost (cleared cookies, a reinstalled app), SheRides reopens
 * her account with it, so she never types her number or fills a form again.
 */
const KEY = "sherides:member-phone";

export function rememberedPhone(): string | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value && /^8801\d{9}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function rememberPhone(phone: string | null | undefined) {
  try {
    if (phone && /^8801\d{9}$/.test(phone)) window.localStorage.setItem(KEY, phone);
  } catch {
    /* private mode: nothing to keep */
  }
}

export function forgetPhone() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
