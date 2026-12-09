import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { captainApplicationPath, captainPendingPath } from "./lib/captain-onboarding";
import { isApprovedProfile } from "./lib/profile";
import { persistentCookie } from "./lib/session-cookie";

const PUBLIC_PATHS = new Set([
  "/",
  "/about",
  "/privacy",
  "/contact",
  "/login",
  "/admin-login",
  "/signup",
  "/download",
  "/map-test",
  "/install",
  "/app",
  "/get",
  "/apk",
  "/sherides.apk",
  "/partner",
  "/auth/callback",
  "/api/keep-alive",
  "/api/version",
  "/api/push/config",
  "/api/join",
  "/api/member",
]);
const AUTH_ONLY_PATHS = new Set(["/verification", "/pending-approval", "/verify-phone"]);
const PUBLIC_METADATA_PATHS = new Set([
  "/manifest.webmanifest",
  "/admin.webmanifest",
  "/robots.txt",
  "/llms.txt",
  "/sitemap.xml",
  "/sw.js",
  "/apple-touch-icon",
  "/apple-touch-icon-precomposed",
  "/apple-icon",
]);

function isPublicPath(pathname: string) {
  if (PUBLIC_PATHS.has(pathname)) return true;
  if (pathname.startsWith("/_next/")) return true;
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/track/")) return true;
  if (pathname.startsWith("/staff/")) return true;
  if (pathname.startsWith("/rs/")) return true;
  if (PUBLIC_METADATA_PATHS.has(pathname)) return true;
  if (/\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|mjs|css|woff2?|map)$/i.test(pathname)) return true;
  return false;
}

function isAdminAppPath(pathname: string) {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function isAdminApiPath(pathname: string) {
  return pathname === "/api/admin" || pathname.startsWith("/api/admin/");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return redirectToLogin(request, pathname);
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, persistentCookie(value, options))
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return redirectToLogin(request, pathname);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("verified, role")
    .eq("id", user.id)
    .maybeSingle();

  if (pathname === "/pending-approval" || pathname === "/verify-phone") {
    if (isApprovedProfile(profile)) {
      const next = pathname === "/pending-approval" && request.nextUrl.searchParams.get("captain") === "1"
        ? captainApplicationPath : "/go";
      return NextResponse.redirect(new URL(next, request.url));
    }
    if (pathname === "/verify-phone") {
      return NextResponse.redirect(new URL("/pending-approval", request.url));
    }
    return response;
  }

  if (AUTH_ONLY_PATHS.has(pathname)) {
    return response;
  }

  // Passengers book without admin approval. Partners are still blocked inside rider actions.
  if (!isApprovedProfile(profile) && pathname === "/go/apply" && request.nextUrl.searchParams.get("role") === "rider") {
    return NextResponse.redirect(new URL(captainPendingPath, request.url));
  }

  // Admin APIs: non-admins get a hard 403 before the route even runs.
  if (isAdminApiPath(pathname) && profile?.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (isAdminAppPath(pathname)) {
    if (profile?.role !== "admin" && profile?.role !== "moderator") {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return response;
  }

  return response;
}

function redirectToLogin(request: NextRequest, pathname: string) {
  const login = request.nextUrl.clone();
  login.pathname = isAdminAppPath(pathname) ? "/admin-login" : "/login";
  const nextPath = `${pathname}${request.nextUrl.search}`;
  login.search = "";
  if (pathname !== "/login" && pathname !== "/admin-login") {
    login.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
