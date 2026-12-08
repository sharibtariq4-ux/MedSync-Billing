// API › Platform › common · helper · used by: all portals
// What it does: Private file storage for uploads: checks the real file type and keeps safe file names.
import { BadRequestException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { decryptBuffer, encryptBuffer, isEncrypted } from "./encryption";

/** Recognised by the file's first bytes, never by its name or the browser's MIME type. */
export function sniffDocument(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  const tiff = buffer.subarray(0, 4).toString("hex");
  if (tiff === "49492a00" || tiff === "4d4d002a") return { mime: "image/tiff", ext: "tif" };
  // HEIC/HEIF (iPhone photos): "ftyp" box with a heic/heif/mif1 brand.
  if (buffer.subarray(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|heif|mif1|msf1)$/.test(buffer.subarray(8, 12).toString("latin1"))) {
    return { mime: "image/heic", ext: "heic" };
  }
  return null;
}

export function safeFileName(name: string | undefined, fallbackExt: string) {
  return path.basename(name || `document.${fallbackExt}`).replace(/[^\w.\- ()]/g, "_").slice(0, 150);
}

/**
 * Private files on local disk under UPLOAD_DIR, served only through authenticated
 * routes. With DATA_ENCRYPTION_KEY set, each file is encrypted (AES-256-GCM) before it's
 * written; files saved before that still open.
 */
export class PrivateFileStore {
  private readonly root: string;

  constructor(uploadDir: string, private readonly folder: string, private readonly key: Buffer | null = null) {
    this.root = path.resolve(uploadDir);
  }

  async save(organizationId: string, buffer: Buffer, ext: string): Promise<string> {
    const key = path.posix.join(this.folder, organizationId, `${randomUUID()}.${ext}`);
    const target = this.resolve(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, this.key ? encryptBuffer(buffer, this.key) : buffer, { flag: "wx", mode: 0o600 });
    return key;
  }

  async read(key: string): Promise<Buffer> {
    let stored: Buffer;
    try {
      stored = await fs.readFile(this.resolve(key));
    } catch {
      throw new NotFoundException("The file is missing from storage.");
    }
    if (!isEncrypted(stored)) return stored;
    if (!this.key) throw new ServiceUnavailableException("This file is encrypted, and the server's DATA_ENCRYPTION_KEY isn't set.");
    try {
      return decryptBuffer(stored, this.key);
    } catch {
      throw new ServiceUnavailableException("This file can't be opened: the encryption key changed or the file is damaged.");
    }
  }

  async remove(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }

  /** Keys come from the database, but are still confined to the upload root. */
  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) throw new BadRequestException("Invalid file reference.");
    return target;
  }
}
