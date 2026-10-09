import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge middleware (design.md §5.3 step 1). The in-memory Session_Store is not
 * readable here (separate runtime), so this performs only a lightweight
 * presence-marker check: it redirects an obviously-unauthenticated request
 * away from authenticated routes before any React runs, and bounces an
 * obviously-authenticated visitor off the public auth pages. The
 * authoritative check (and silent refresh on reload) happens in the
 * `(authenticated)` layout.
 */

const PRESENCE_COOKIE = "orbit_session";

/** Path prefixes that require a session (the authenticated route groups). */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/shipments",
  "/assignments",
  "/profile",
  "/account",
  "/notifications",
  "/users",
  "/customers",
  "/couriers",
  "/analytics",
  "/audit-logs",
  "/scan",
];

const AUTH_PAGES = ["/login", "/register"];

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.get(PRESENCE_COOKIE)?.value === "1";

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  if (isProtected && !hasSession) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    return NextResponse.redirect(url);
  }

  const isAuthPage = AUTH_PAGES.some((p) => pathname === p);
  if (isAuthPage && hasSession) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Run on everything except Next internals and static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|models|.*\\.svg).*)"],
};
