import { createHash, randomBytes } from "node:crypto";

/** Opaque, URL-safe random token for refresh sessions and invitations. */
export function createOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Tokens are stored only as SHA-256 hashes so a database leak cannot be replayed. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
