// API › Access › auth · helper · used by: all portals (sign-in)
// What it does: The sign-in cookies (access, refresh and session hint): their names, reading and writing them.
export const ACCESS_COOKIE = "medsync_access";
export const REFRESH_COOKIE = "medsync_refresh";
/**
 * Holds no secret. Lets the Next.js proxy route signed-in users optimistically,
 * because the refresh cookie is scoped to auth endpoints and never reaches pages.
 */
export const SESSION_HINT_COOKIE = "medsync_session";

/** The refresh cookie is only sent to auth endpoints, never to data APIs. */
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;

    const key = part.slice(0, separator).trim();
    if (key !== name) continue;

    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }

  return null;
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; path: string; secure: boolean },
): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Strict",
    `Path=${options.path}`,
    `Max-Age=${options.maxAgeSeconds}`,
    ...(options.secure ? ["Secure"] : []),
  ].join("; ");
}

type SessionCookies = { accessToken: string; refreshToken: string; refreshExpiresAt: Date };
type HeaderResponse = { setHeader(name: string, value: string[]): unknown };

function setCookies(response: HeaderResponse, access: string, refresh: string, accessSeconds: number, refreshSeconds: number, secure: boolean) {
  response.setHeader("Set-Cookie", [
    serializeCookie(ACCESS_COOKIE, access, { maxAgeSeconds: accessSeconds, path: "/", secure }),
    serializeCookie(REFRESH_COOKIE, refresh, { maxAgeSeconds: refreshSeconds, path: REFRESH_COOKIE_PATH, secure }),
    serializeCookie(SESSION_HINT_COOKIE, refreshSeconds > 0 ? "1" : "", { maxAgeSeconds: refreshSeconds, path: "/", secure }),
  ]);
}

/** Signs the browser in and returns what the page needs. */
export function sendSession<T>(response: HeaderResponse, session: SessionCookies & { user: T }, secure: boolean) {
  const refreshSeconds = Math.max(0, Math.floor((session.refreshExpiresAt.getTime() - Date.now()) / 1000));
  // The access cookie outlives the JWT slightly; the JWT expiry is authoritative.
  setCookies(response, session.accessToken, session.refreshToken, 15 * 60, refreshSeconds, secure);
  return { user: session.user };
}

export function clearSession(response: HeaderResponse, secure: boolean) {
  setCookies(response, "", "", 0, 0, secure);
}
