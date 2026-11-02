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
