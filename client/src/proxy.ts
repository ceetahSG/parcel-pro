import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/customer",
  "/operator",
  "/admin",
  "/profile",
];

const SESSION_COOKIE_NAMES = [
  "parcelpro.session_token",
  "__Secure-parcelpro.session_token",
];

/**
 * Optimistic UX redirect when no Better Auth session cookie is present.
 * Authoritative session, account status and role verification still happen in
 * protected Server Components and on every Express API request.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!isProtected) {
    return NextResponse.next();
  }

  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) =>
    request.cookies.has(name),
  );

  if (!hasSessionCookie) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/customer/:path*",
    "/operator/:path*",
    "/admin/:path*",
    "/profile/:path*",
  ],
};
