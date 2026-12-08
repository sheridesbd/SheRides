/** How long a rider or partner stays signed in on this phone (~13 months). */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 400;

type CookieOptions = {
  domain?: string;
  expires?: Date;
  httpOnly?: boolean;
  maxAge?: number;
  path?: string;
  sameSite?: boolean | "lax" | "strict" | "none";
  secure?: boolean;
  priority?: "low" | "medium" | "high";
  partitioned?: boolean;
};

/**
 * Session cookies set by the server must outlive the browser tab.
 * A cleared cookie (empty value or maxAge 0) stays cleared.
 */
export function persistentCookie(value: string, options?: CookieOptions): CookieOptions {
  const clearing = value.length === 0 || options?.maxAge === 0;
  const rest: CookieOptions = { ...(options ?? {}) };
  delete rest.expires;
  delete rest.maxAge;
  return {
    ...rest,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: clearing ? 0 : SESSION_MAX_AGE_SECONDS,
  };
}
