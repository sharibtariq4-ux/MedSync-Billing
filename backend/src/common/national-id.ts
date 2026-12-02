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
