// API › Access › me · helper · used by: all portals (own profile and settings)
// What it does: Stores and serves profile pictures.
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import sharp from "sharp";
import { dataKey, decryptBuffer, encryptBuffer, isEncrypted } from "../../platform/common/encryption";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_SIZE = 512;
const MIN_DIMENSION = 64;
const MAX_INPUT_PIXELS = 40_000_000;
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

/** Versioned URL so browsers cache each picture but pick up changes immediately. */
export function avatarUrlFor(userId: string, avatarKey: string | null): string | null {
  if (!avatarKey) return null;
  const version = path.basename(avatarKey, ".webp").split("-").pop();
  return `/api/v1/users/${encodeURIComponent(userId)}/avatar?v=${version}`;
}

/**
 * Profile pictures on private local disk (UPLOAD_DIR), encrypted when DATA_ENCRYPTION_KEY is set.
 * Files are never served statically, only through authenticated routes.
 */
@Injectable()
export class AvatarStorage {
  private readonly logger = new Logger(AvatarStorage.name);
  private readonly root: string;
  private readonly key: Buffer | null;

  constructor(config: ConfigService) {
    this.root = path.resolve(config.get<string>("UPLOAD_DIR", "./storage"));
    this.key = dataKey(config.get<string>("DATA_ENCRYPTION_KEY"));
  }

  /**
   * Validates by decoding the image (not by trusting the file name or MIME type),
   * then re-encodes to a square WebP. Re-encoding drops EXIF data such as GPS
   * location and neutralizes malformed or polyglot files.
   */
  async save(organizationId: string, userId: string, input: Buffer): Promise<string> {
    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    } catch {
      throw new BadRequestException("That file isn't a readable image. Upload a JPEG, PNG or WebP picture.");
    }

    if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) {
      throw new BadRequestException("Upload a JPEG, PNG or WebP picture.");
    }
    if ((metadata.width ?? 0) < MIN_DIMENSION || (metadata.height ?? 0) < MIN_DIMENSION) {
      throw new BadRequestException(`Pictures must be at least ${MIN_DIMENSION}×${MIN_DIMENSION} pixels.`);
    }

    let output: Buffer;
    try {
      output = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate() // honor the camera orientation before metadata is discarded
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      throw new BadRequestException("That picture could not be processed. Try a different file.");
    }

    const key = path.posix.join(
      "avatars",
      organizationId,
      `${userId}-${randomBytes(9).toString("base64url")}.webp`,
    );
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, this.key ? encryptBuffer(output, this.key) : output, { mode: 0o600 });
    return key;
  }

  async read(key: string): Promise<Buffer> {
    const stored = await readFile(this.resolve(key));
    if (!isEncrypted(stored)) return stored;
    if (!this.key) throw new Error("DATA_ENCRYPTION_KEY isn't set, so this picture can't be opened.");
    return decryptBuffer(stored, this.key);
  }

  async remove(key: string | null): Promise<void> {
    if (!key) return;
    try {
      await rm(this.resolve(key), { force: true });
    } catch (error) {
      this.logger.warn(`Could not delete avatar ${key}: ${String(error)}`);
    }
  }

  /** Keys come from the database, but are still confined to the upload root. */
  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) {
      throw new BadRequestException("Invalid file reference.");
    }
    return target;
  }
}
