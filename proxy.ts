import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic route protection only: it checks that a session cookie is present so
 * signed-out visitors never see a workspace shell. Real authorization (role,
 * permission, tenant) is enforced by the API on every request, and the
 * dashboard re-verifies the session through GET /api/v1/auth/me.
 */
const SESSION_HINT_COOKIE = "medsync_session";

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_HINT_COOKIE)) return NextResponse.next();

  const login = new URL("/login", request.nextUrl);
  const destination = request.nextUrl.pathname + request.nextUrl.search;
  if (destination !== "/dashboard") login.searchParams.set("next", destination);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
