// API › Platform › common · helper · used by: all portals
// What it does: CNIC and other ID card numbers are only ever stored encrypted.
import { ServiceUnavailableException } from "@nestjs/common";
import { dataKey, decryptBuffer, encryptBuffer } from "./encryption";

/** CNIC and other ID card numbers are only ever stored encrypted. */
export function encryptNationalId(value: string | undefined, secret: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const key = dataKey(secret);
  if (!key) throw new ServiceUnavailableException("ID card numbers can't be saved until DATA_ENCRYPTION_KEY is set on the server.");
  return encryptBuffer(Buffer.from(trimmed, "utf8"), key).toString("base64");
}

/** The last four characters, such as •••• 4321. Null if there's no number or it can't be read. */
export function maskNationalId(stored: string | null, secret: string | undefined): string | null {
  const key = dataKey(secret);
  if (!stored || !key) return null;
  try {
    return `•••• ${decryptBuffer(Buffer.from(stored, "base64"), key).toString("utf8").slice(-4)}`;
  } catch {
    return null;
  }
}

/** The full number, for an administrator's audited "Reveal". Null if there's none or it can't be read. */
export function revealNationalId(stored: string | null, secret: string | undefined): string | null {
  const key = dataKey(secret);
  if (!stored || !key) return null;
  try {
    return decryptBuffer(Buffer.from(stored, "base64"), key).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * A Pakistani CNIC (13 digits) as 35202-*****-1. Other numbers keep their first two and last
 * characters. Dashes and spaces in the number are kept where they were.
 */
export function maskCnic(full: string | null): string | null {
  if (!full) return null;
  const digits = full.replace(/\D/g, "");
  if (digits.length === 13) return `${digits.slice(0, 5)}-*****-${digits.slice(12)}`;
  const chars = [...full];
  const positions = chars.map((char, index) => (/[A-Za-z0-9]/.test(char) ? index : -1)).filter((index) => index >= 0);
  const keep = new Set([...positions.slice(0, 2), ...positions.slice(-1)]);
  return chars.map((char, index) => (positions.includes(index) && !keep.has(index) ? "*" : char)).join("");
}
