// API › Platform › common · helper · used by: all portals
// What it does: Encrypts and decrypts stored data (profile pictures, documents and practice keys).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for stored files and integration keys, with the key from
 * DATA_ENCRYPTION_KEY. It's separate from the sign-in secret so that secret can be
 * changed without making stored data unreadable. Losing this key loses the data.
 */
const MAGIC = Buffer.from("MSENC1\n", "latin1");

export function dataKey(value: string | undefined): Buffer | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.length < 32) throw new Error("DATA_ENCRYPTION_KEY must be at least 32 characters.");
  return createHash("sha256").update(trimmed, "utf8").digest();
}

export function encryptBuffer(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export const isEncrypted = (stored: Buffer) => stored.subarray(0, MAGIC.length).equals(MAGIC);

/** Throws when the key is wrong or the data was changed. */
export function decryptBuffer(stored: Buffer, key: Buffer): Buffer {
  const iv = stored.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = stored.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(stored.subarray(MAGIC.length + 28)), decipher.final()]);
}
