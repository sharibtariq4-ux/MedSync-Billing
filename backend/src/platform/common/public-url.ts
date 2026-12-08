// API › Platform › common · helper · used by: all portals
// What it does: The website address a patient's phone opens (links in QR codes and waiting-list links).
import { createHash, randomBytes } from "node:crypto";
import type { ConfigService } from "@nestjs/config";

/**
 * The website address a patient's phone opens (links in QR codes and waiting-list links).
 * PUBLIC_APP_URL is the public address (https://app.example.com, or this PC's Wi-Fi address while
 * testing). Without it, FRONTEND_ORIGIN is used, which is often http://localhost:3000: fine on this
 * computer, but a phone can't open it.
 */
export function publicAppUrl(config: Pick<ConfigService, "get">): string {
  const value = config.get<string>("PUBLIC_APP_URL")?.trim() || config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000");
  return value.replace(/\/$/, "");
}

/** True when the address only works on this computer (a phone that scans it opens nothing). */
export function onlyThisComputer(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "::1" || host === "[::1]" || host.startsWith("127.");
  } catch {
    return true;
  }
}

/** A random token for a link, and the hash that is stored instead of it. */
export function newLinkToken(bytes = 24) {
  const token = randomBytes(bytes).toString("base64url");
  return { token, hash: hashLinkToken(token) };
}

export const hashLinkToken = (token: string) => createHash("sha256").update(token).digest("hex");
