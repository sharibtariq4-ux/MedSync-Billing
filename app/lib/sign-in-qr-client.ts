// Website › shared logic (lib)
// What it does: Talks to the API about sign-in QR codes.
import { apiRequest, type SessionUser } from "./api-client";
import type { ApiRole } from "./roles";

/** How long a new sign-in QR code works, in minutes. */
export const QR_LIFETIMES = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 1440, label: "24 hours" },
] as const;

export type QrStatus = "ACTIVE" | "USED" | "REVOKED" | "EXPIRED";
export type QrPerson = { id: string; name: string; role: ApiRole; memberCode: string | null; hospital: string };
export type QrCodeRow = { id: string; createdAt: string; expiresAt: string; status: QrStatus; usedAt: string | null; revokedAt: string | null };
/** A new code. The link (and the picture of it) holds the only copy of the secret: it's never shown again. */
export type CreatedQr = { id: string; expiresAt: string; link: string; image: string; portal: string; person: Omit<QrPerson, "id"> };
export type QrPreview = { name: string; role: ApiRole; roleName: string; portal: string; hospital: string; expiresAt: string };

const query = (userId?: string) => (userId ? `?userId=${encodeURIComponent(userId)}` : "");
const post = <T>(path: string, body: unknown, skipRefresh = false) =>
  apiRequest<T>(path, { method: "POST", body: JSON.stringify(body), skipRefresh });

/** Without userId: your own. With it: a person in your hospital (administrators). */
export const listSignInQrs = (userId?: string) => apiRequest<{ person: QrPerson; codes: QrCodeRow[] }>(`/sign-in-qr${query(userId)}`);
/** Makes a new code; any earlier code for the same person stops working. */
export const createSignInQr = (input: { userId?: string; minutes: number }) => post<CreatedQr>("/sign-in-qr", input);
/** Stops one code, or every live code the person has. */
export const revokeSignInQr = (input: { userId?: string; qrId?: string }) => post<{ revoked: number }>("/sign-in-qr/revoke", input);

/** The scanning phone's side: what the code opens, then signing in with it. */
export const previewQrSignIn = (token: string) => post<QrPreview>("/auth/qr/preview", { token }, true);
export const signInWithQr = (token: string) =>
  post<{ user: SessionUser } | { twoFactorRequired: true; challenge: string }>("/auth/qr/login", { token }, true);
