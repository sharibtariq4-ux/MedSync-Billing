// API › Clinical care › patient-records · business logic (service) · used by: Receptionist, Doctor and Patient
// What it does: Files on the patient's record.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { dataKey } from "../../platform/common/encryption";
import { PrivateFileStore, safeFileName, sniffDocument } from "../../platform/common/file-storage";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { NotificationService } from "../../platform/notifications/notification.service";

export const DOCUMENT_MAX_BYTES = 15 * 1024 * 1024;

export const DOCUMENT_CATEGORIES = {
  INSURANCE_CARD: "Insurance card",
  PHOTO_ID: "Photo ID",
  REFERRAL: "Referral",
  CONSENT: "Signed consent",
  BILLING: "Billing document",
  LAB_RESULT: "Lab result",
  IMAGING: "Imaging report",
  CLINICAL: "Clinical document",
  PROGRESS_PHOTO: "Progress photo",
  OTHER: "Other",
} as const;
export type DocumentCategory = keyof typeof DOCUMENT_CATEGORIES;

/** Clinical content: only people with clinical access see these (admins and billing don't by default). */
const CLINICAL: DocumentCategory[] = ["LAB_RESULT", "IMAGING", "CLINICAL", "PROGRESS_PHOTO"];
/** What patients may upload themselves from the portal. */
const PATIENT_UPLOADABLE: DocumentCategory[] = ["INSURANCE_CARD", "PHOTO_ID", "REFERRAL", "OTHER"];

const present = (document: {
  id: string; fileName: string; mimeType: string; sizeBytes: number; category: string; description: string | null;
  sharedWithPatient: boolean; uploadedByPatient: boolean; createdAt: Date;
}) => ({
  id: document.id,
  fileName: document.fileName,
  mimeType: document.mimeType,
  sizeBytes: document.sizeBytes,
  category: document.category,
  categoryLabel: DOCUMENT_CATEGORIES[document.category as DocumentCategory] ?? document.category,
  description: document.description,
  sharedWithPatient: document.sharedWithPatient,
  uploadedByPatient: document.uploadedByPatient,
  createdAt: document.createdAt,
});

/**
 * Files on the patient's record. Staff upload and choose what the patient sees;
 * patients upload insurance cards, IDs and referrals from the portal.
 */
@Injectable()
export class DocumentsService {
  private readonly store: PrivateFileStore;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    config: ConfigService,
  ) {
    this.store = new PrivateFileStore(config.get<string>("UPLOAD_DIR", "./storage"), "patient-documents", dataKey(config.get<string>("DATA_ENCRYPTION_KEY")));
  }

  categories() {
    return Object.entries(DOCUMENT_CATEGORIES).map(([code, label]) => ({ code, label, clinical: CLINICAL.includes(code as DocumentCategory) }));
  }

  private seesClinical(user: AuthenticatedUser) {
    return user.permissions.includes(Permission.ClinicalRead);
  }

  /* ---------- Staff ---------- */

  async list(patientId: string, user: AuthenticatedUser) {
    await this.patient(patientId, user);
    const documents = await this.prisma.patientDocument.findMany({
      where: { organizationId: user.organizationId, patientId, ...(this.seesClinical(user) ? {} : { category: { notIn: CLINICAL } }) },
      orderBy: { createdAt: "desc" },
    });
    return { documents: documents.map(present), canSeeClinical: this.seesClinical(user), categories: this.categories() };
  }

  async upload(
    patientId: string,
    file: { buffer: Buffer; originalname: string; size: number } | undefined,
    meta: { category?: string; description?: string; sharedWithPatient?: boolean | string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const patient = await this.patient(patientId, user);
    const category = (meta.category ?? "OTHER").toUpperCase() as DocumentCategory;
    if (!DOCUMENT_CATEGORIES[category]) throw new BadRequestException("Choose a document type.");
    if (CLINICAL.includes(category) && !user.permissions.includes(Permission.ClinicalWrite)) {
      throw new ForbiddenException("Only clinicians can add clinical documents.");
    }
    const shared = meta.sharedWithPatient === true || meta.sharedWithPatient === "true";
    const document = await this.save(patient, file, category, meta.description, shared, false, user, ipAddress);
    if (shared && patient.userId) {
      await this.notifications.notifyUser(user.organizationId, patient.userId, {
        type: "DOCUMENT_SHARED",
        title: "The practice shared a document with you",
        body: DOCUMENT_CATEGORIES[category],
        link: "/dashboard/patient/documents",
      });
    }
    return document;
  }

  async update(documentId: string, input: { category?: string; description?: string | null; sharedWithPatient?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const document = await this.find(documentId, user);
    const category = input.category ? (input.category.toUpperCase() as DocumentCategory) : undefined;
    if (category && !DOCUMENT_CATEGORIES[category]) throw new BadRequestException("Choose a document type.");
    if (category && CLINICAL.includes(category) && !user.permissions.includes(Permission.ClinicalWrite)) {
      throw new ForbiddenException("Only clinicians can file documents as clinical.");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.patientDocument.update({
        where: { id: document.id },
        data: {
          category,
          description: input.description === undefined ? undefined : input.description?.trim().slice(0, 300) || null,
          sharedWithPatient: input.sharedWithPatient,
        },
      });
      await recordAudit(tx, user, "PATIENT_DOCUMENT_UPDATED", "PatientDocument", document.id, { details: { sharedWithPatient: input.sharedWithPatient }, ipAddress });
      return result;
    });
    return present(updated);
  }

  async remove(documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const document = await this.find(documentId, user);
    await this.prisma.$transaction(async (tx) => {
      await tx.patientDocument.delete({ where: { id: document.id } });
      await recordAudit(tx, user, "PATIENT_DOCUMENT_DELETED", "PatientDocument", document.id, { details: { patientId: document.patientId, fileName: document.fileName }, ipAddress });
    });
    await this.store.remove(document.storageKey);
    return { removed: true };
  }

  async read(documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const document = await this.find(documentId, user);
    // Viewing a patient's file is itself auditable.
    await recordAudit(this.prisma, user, "PATIENT_DOCUMENT_VIEWED", "PatientDocument", document.id, { ipAddress });
    return { buffer: await this.store.read(document.storageKey), fileName: document.fileName, mimeType: document.mimeType };
  }

  /* ---------- Patient portal ---------- */

  async myDocuments(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const documents = await this.prisma.patientDocument.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, OR: [{ sharedWithPatient: true }, { uploadedByPatient: true }] },
      orderBy: { createdAt: "desc" },
    });
    return {
      documents: documents.map(present),
      uploadCategories: PATIENT_UPLOADABLE.map((code) => ({ code, label: DOCUMENT_CATEGORIES[code] })),
    };
  }

  async myUpload(file: { buffer: Buffer; originalname: string; size: number } | undefined, meta: { category?: string; description?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const category = (meta.category ?? "OTHER").toUpperCase() as DocumentCategory;
    if (!PATIENT_UPLOADABLE.includes(category)) throw new BadRequestException("Choose insurance card, photo ID, referral or other.");
    const count = await this.prisma.patientDocument.count({ where: { organizationId: user.organizationId, patientId: patient.id, uploadedByPatient: true } });
    if (count >= 50) throw new BadRequestException("You've uploaded the maximum number of documents. Contact the practice.");
    const document = await this.save(patient, file, category, meta.description, true, true, user, ipAddress);
    await this.notifications.notifyRoles(user.organizationId, [UserRole.RECEPTIONIST], {
      type: "PATIENT_DOCUMENT_UPLOADED",
      title: `${patient.firstName} ${patient.lastName} uploaded a ${DOCUMENT_CATEGORIES[category].toLowerCase()}`,
      link: `/dashboard/patients/${patient.id}/documents`,
    });
    return document;
  }

  async myRead(documentId: string, user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const document = await this.prisma.patientDocument.findFirst({
      where: { id: documentId, organizationId: user.organizationId, patientId: patient.id, OR: [{ sharedWithPatient: true }, { uploadedByPatient: true }] },
    });
    if (!document) throw new NotFoundException("Document not found.");
    return { buffer: await this.store.read(document.storageKey), fileName: document.fileName, mimeType: document.mimeType };
  }

  /* ---------- Secure-message attachments ---------- */

  /** Checks a file before a message is created for it; returns the detected type. */
  checkFile(file: { buffer: Buffer; size: number } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose a file.");
    if (file.size > DOCUMENT_MAX_BYTES) throw new BadRequestException("Files can be up to 15 MB.");
    const kind = sniffDocument(file.buffer);
    if (!kind) throw new BadRequestException("Attach a PDF or a photo (JPEG, PNG, WebP, HEIC or TIFF).");
    return kind;
  }

  /**
   * Files a message attachment on the patient's record. Patients always see files in
   * their own conversations; staff see them under the patient's documents.
   */
  async attachToMessage(
    patientId: string,
    messageId: string,
    file: { buffer: Buffer; originalname: string; size: number },
    category: DocumentCategory,
    fromPatient: boolean,
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (fromPatient) {
      const count = await this.prisma.patientDocument.count({ where: { organizationId: user.organizationId, patientId, uploadedByPatient: true } });
      if (count >= 50) throw new BadRequestException("You've sent the maximum number of files. Contact the practice.");
    }
    const document = await this.save({ id: patientId }, file, category, "Sent in a secure message", true, fromPatient, user, ipAddress, messageId);
    return document;
  }

  /** Attachments for a set of messages (the caller has already checked access to the thread). */
  async forMessages(organizationId: string, messageIds: string[]) {
    if (!messageIds.length) return [];
    return this.prisma.patientDocument.findMany({
      where: { organizationId, messageId: { in: messageIds } },
      select: { id: true, messageId: true, fileName: true, mimeType: true, sizeBytes: true },
      orderBy: { createdAt: "asc" },
    });
  }

  /** Reads one message attachment (the caller has already checked access to the thread). */
  async readAttachment(organizationId: string, messageIds: string[], documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const document = await this.prisma.patientDocument.findFirst({ where: { id: documentId, organizationId, messageId: { in: messageIds } } });
    if (!document) throw new NotFoundException("Attachment not found.");
    if (user.role !== UserRole.PATIENT) await recordAudit(this.prisma, user, "PATIENT_DOCUMENT_VIEWED", "PatientDocument", document.id, { ipAddress });
    return { buffer: await this.store.read(document.storageKey), fileName: document.fileName, mimeType: document.mimeType };
  }

  /* ---------- Helpers ---------- */

  private async save(
    patient: { id: string },
    file: { buffer: Buffer; originalname: string; size: number } | undefined,
    category: DocumentCategory,
    description: string | undefined,
    sharedWithPatient: boolean,
    uploadedByPatient: boolean,
    user: AuthenticatedUser,
    ipAddress?: string,
    messageId?: string,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose a file.");
    if (file.size > DOCUMENT_MAX_BYTES) throw new BadRequestException("Files can be up to 15 MB.");
    const kind = sniffDocument(file.buffer);
    if (!kind) throw new BadRequestException("Upload a PDF or a photo (JPEG, PNG, WebP, HEIC or TIFF).");
    if (category === "PROGRESS_PHOTO" && !kind.mime.startsWith("image/")) throw new BadRequestException("Progress photos must be images (JPEG, PNG, WebP, HEIC or TIFF).");
    const key = await this.store.save(user.organizationId, file.buffer, kind.ext);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const document = await tx.patientDocument.create({
          data: {
            organizationId: user.organizationId,
            patientId: patient.id,
            fileName: safeFileName(file.originalname, kind.ext),
            mimeType: kind.mime,
            sizeBytes: file.size,
            storageKey: key,
            category,
            description: description?.trim().slice(0, 300) || null,
            sharedWithPatient,
            uploadedByPatient,
            uploadedById: user.id,
            messageId: messageId ?? null,
          },
        });
        await recordAudit(tx, user, "PATIENT_DOCUMENT_ADDED", "PatientDocument", document.id, { details: { patientId: patient.id, category }, ipAddress });
        return document;
      });
      return present(created);
    } catch (error) {
      await this.store.remove(key);
      throw error;
    }
  }

  private async patient(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { id: true, userId: true, firstName: true, lastName: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    return patient;
  }

  private async find(documentId: string, user: AuthenticatedUser) {
    const document = await this.prisma.patientDocument.findFirst({ where: { id: documentId, organizationId: user.organizationId } });
    if (!document) throw new NotFoundException("Document not found.");
    if (CLINICAL.includes(document.category as DocumentCategory) && !this.seesClinical(user)) throw new NotFoundException("Document not found.");
    return document;
  }

  private async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }
}
