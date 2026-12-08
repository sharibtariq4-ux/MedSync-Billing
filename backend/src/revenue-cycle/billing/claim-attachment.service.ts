// API › Revenue cycle › billing · business logic (service) · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Supporting documents for a claim, on private local disk under UPLOAD_DIR and served only through authenticated routes.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ClaimStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** PWK01 report type codes most often used for claim attachments. */
export const ATTACHMENT_TYPES: Record<string, string> = {
  "09": "Progress report",
  "OZ": "Support data for claim",
  "B4": "Referral form",
  "OB": "Operative note",
  "DG": "Diagnostic report",
  "EB": "Explanation of benefits (other payer)",
  "LA": "Laboratory results",
  "RX": "Prescription",
  "PN": "Physical therapy notes",
  "CT": "Certification",
  "03": "Report justifying treatment beyond guidelines",
};

/** Recognised by the file's first bytes, not by its name or the browser's MIME type. */
function sniff(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  const tiff = buffer.subarray(0, 4).toString("hex");
  if (tiff === "49492a00" || tiff === "4d4d002a") return { mime: "image/tiff", ext: "tif" };
  return null;
}

/**
 * Supporting documents for a claim, on private local disk under UPLOAD_DIR and served
 * only through authenticated routes. Production should use encrypted object storage.
 */
@Injectable()
export class ClaimAttachmentService {
  private readonly root: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.root = path.resolve(config.get<string>("UPLOAD_DIR", "./storage"));
  }

  async upload(
    claimId: string,
    file: { buffer: Buffer; originalname: string; size: number } | undefined,
    meta: { reportType?: string; description?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose a file to attach.");
    if (file.size > ATTACHMENT_MAX_BYTES) throw new BadRequestException("Attachments can be up to 10 MB.");
    const kind = sniff(file.buffer);
    if (!kind) throw new BadRequestException("Attach a PDF, JPEG, PNG or TIFF file.");
    const reportType = (meta.reportType ?? "OZ").toUpperCase();
    if (!ATTACHMENT_TYPES[reportType]) throw new BadRequestException("Choose a document type.");

    const claim = await this.prisma.claim.findFirst({ where: { id: claimId, organizationId: user.organizationId }, select: { id: true, status: true } });
    if (!claim) throw new NotFoundException("Claim not found.");
    if (claim.status === ClaimStatus.CLOSED) throw new BadRequestException("This claim is closed.");
    const count = await this.prisma.claimAttachment.count({ where: { claimId, organizationId: user.organizationId } });
    if (count >= 20) throw new BadRequestException("A claim can have at most 20 attachments.");

    const key = path.posix.join("claim-attachments", user.organizationId, `${randomUUID()}.${kind.ext}`);
    const target = this.resolve(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.buffer, { flag: "wx" });

    const safeName = path.basename(file.originalname || `attachment.${kind.ext}`).replace(/[^\w.\- ()]/g, "_").slice(0, 150);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.claimAttachment.create({
          data: {
            organizationId: user.organizationId,
            claimId,
            fileName: safeName,
            mimeType: kind.mime,
            sizeBytes: file.size,
            storageKey: key,
            reportType,
            description: meta.description?.trim().slice(0, 300) || null,
            uploadedById: user.id,
          },
        });
        await recordAudit(tx, user, "CLAIM_ATTACHMENT_ADDED", "Claim", claimId, { details: { attachmentId: created.id }, ipAddress });
        return created;
      });
    } catch (error) {
      await fs.rm(target, { force: true });
      throw error;
    }
  }

  async read(claimId: string, attachmentId: string, user: AuthenticatedUser) {
    const attachment = await this.prisma.claimAttachment.findFirst({ where: { id: attachmentId, claimId, organizationId: user.organizationId } });
    if (!attachment) throw new NotFoundException("Attachment not found.");
    const buffer = await fs.readFile(this.resolve(attachment.storageKey)).catch(() => {
      throw new NotFoundException("The file is missing from storage.");
    });
    return { buffer, fileName: attachment.fileName, mimeType: attachment.mimeType };
  }

  async remove(claimId: string, attachmentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const attachment = await this.prisma.claimAttachment.findFirst({
      where: { id: attachmentId, claimId, organizationId: user.organizationId },
      include: { claim: { select: { status: true } } },
    });
    if (!attachment) throw new NotFoundException("Attachment not found.");
    const sent: ClaimStatus[] = [ClaimStatus.SUBMITTED, ClaimStatus.ACKNOWLEDGED, ClaimStatus.IN_ADJUDICATION];
    if (sent.includes(attachment.claim.status)) throw new BadRequestException("The claim is with the payer; its attachments can't be removed now.");
    await this.prisma.$transaction(async (tx) => {
      await tx.claimAttachment.delete({ where: { id: attachment.id } });
      await recordAudit(tx, user, "CLAIM_ATTACHMENT_REMOVED", "Claim", claimId, { details: { attachmentId }, ipAddress });
    });
    await fs.rm(this.resolve(attachment.storageKey), { force: true });
    return { removed: true };
  }

  /** Keys come from the database, but are still confined to the upload root. */
  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) throw new BadRequestException("Invalid file reference.");
    return target;
  }
}
