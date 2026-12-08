// API › Clinical care › clinical · business logic (service) · used by: Doctor and Patient (health record)
// What it does: The structured health record: allergies, medications, problems and immunizations, lab orders with results, and downloads of the whole record.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ClinicalItem, EncounterStatus, LabOrder, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { requirePhone } from "../../platform/common/phone";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { fhirBundle } from "./fhir";
import { safetyWarnings } from "./medication-checks";

export const ITEM_KINDS = ["ALLERGY", "MEDICATION", "PROBLEM", "IMMUNIZATION"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
const STATUSES: Record<ItemKind, string[]> = {
  ALLERGY: ["ACTIVE", "INACTIVE", "ENTERED_IN_ERROR"],
  MEDICATION: ["ACTIVE", "INACTIVE", "ENTERED_IN_ERROR"],
  PROBLEM: ["ACTIVE", "INACTIVE", "RESOLVED", "ENTERED_IN_ERROR"],
  IMMUNIZATION: ["COMPLETED", "ENTERED_IN_ERROR"],
};
const TEXT_FIELDS = ["code", "severity", "reaction", "dose", "route", "frequency", "prescriber", "lotNumber", "manufacturer", "site", "notes"] as const;

export type ItemInput = Partial<Record<(typeof TEXT_FIELDS)[number], string | null>> & {
  kind?: ItemKind;
  name?: string;
  status?: string;
  startDate?: string | null;
  endDate?: string | null;
  /** The clinician saw the safety prompts and wants to continue. */
  confirmWarnings?: boolean;
};

export type LabResult = { name: string; value: string; unit?: string; range?: string; flag: "NORMAL" | "LOW" | "HIGH" | "ABNORMAL" };
export type LabInput = { tests: string[]; labName?: string; diagnosisCodes?: string[]; instructions?: string };
export type DetailsInput = {
  phone?: string; address?: string; city?: string; region?: string; postalCode?: string;
  emergencyContactName?: string; emergencyContactRelationship?: string; emergencyContactPhone?: string;
  smsOptIn?: boolean;
};

/**
 * The structured health record: allergies, medications, problems and immunizations, lab
 * orders with results, and downloads of the whole record. Clinicians keep it; patients
 * see their own. Entries are corrected by status, never deleted.
 */
@Injectable()
export class HealthRecordService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  private async patient(id: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { id: true, userId: true, mergedIntoId: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    return patient;
  }

  private async writable(id: string, user: AuthenticatedUser) {
    const patient = await this.patient(id, user);
    if (patient.mergedIntoId) throw new BadRequestException("This chart was merged into another one. Make changes there.");
    return patient;
  }

  private async own(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }

  private date(value: string | null | undefined, label: string): Date | null | undefined {
    if (value === undefined) return undefined;
    if (!value) return null;
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} isn't a valid date.`);
    return date;
  }

  /* ---------- Allergies, medications, problems, immunizations ---------- */

  async items(patientId: string, user: AuthenticatedUser) {
    await this.patient(patientId, user);
    return (await this.itemRows(patientId, user.organizationId)).map((row) => this.presentItem(row));
  }

  private itemRows(patientId: string, organizationId: string, portal = false) {
    return this.prisma.clinicalItem.findMany({
      where: { organizationId, patientId, ...(portal ? { status: { not: "ENTERED_IN_ERROR" } } : {}) },
      orderBy: [{ kind: "asc" }, { status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
    });
  }

  private presentItem(row: ClinicalItem) {
    const { organizationId: _organization, recordedById: _recorded, updatedById: _updated, ...item } = row;
    void [_organization, _recorded, _updated];
    return { ...item, startDate: item.startDate?.toISOString().slice(0, 10) ?? null, endDate: item.endDate?.toISOString().slice(0, 10) ?? null };
  }

  async saveItem(patientId: string, itemId: string | null, input: ItemInput, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.writable(patientId, user);
    const existing = itemId ? await this.prisma.clinicalItem.findFirst({ where: { id: itemId, organizationId: user.organizationId, patientId: patient.id } }) : null;
    if (itemId && !existing) throw new NotFoundException("Entry not found.");
    if (existing?.status === "ENTERED_IN_ERROR") throw new BadRequestException("This entry was marked as entered in error, so it can't be changed. Add a new one.");
    const kind = (existing?.kind ?? input.kind) as ItemKind | undefined;
    if (!kind || !ITEM_KINDS.includes(kind)) throw new BadRequestException("Choose what you're adding.");
    const name = input.name === undefined ? existing?.name : input.name.trim();
    if (!name) throw new BadRequestException("Enter a name.");
    const status = input.status ?? existing?.status ?? (kind === "IMMUNIZATION" ? "COMPLETED" : "ACTIVE");
    if (!STATUSES[kind].includes(status)) throw new BadRequestException("That status doesn't apply here.");
    const startDate = this.date(input.startDate, "The start date");
    const endDate = this.date(input.endDate, "The end date");
    const start = startDate === undefined ? existing?.startDate : startDate;
    const end = endDate === undefined ? existing?.endDate : endDate;
    if (start && end && end < start) throw new BadRequestException("The end date can't be before the start date.");
    if (kind === "IMMUNIZATION") {
      if (!start) throw new BadRequestException("Enter the date the vaccine was given.");
      if (start.getTime() > Date.now() + 86_400_000) throw new BadRequestException("The vaccine date can't be in the future.");
    }

    // Ask again only when something that affects safety changed.
    const becomesActive = status === "ACTIVE" && (!existing || existing.status !== "ACTIVE" || existing.name !== name);
    if (becomesActive && (kind === "MEDICATION" || kind === "ALLERGY") && !input.confirmWarnings) {
      const active = await this.prisma.clinicalItem.findMany({
        where: { organizationId: user.organizationId, patientId: patient.id, status: "ACTIVE", kind: { in: ["ALLERGY", "MEDICATION"] }, ...(existing ? { id: { not: existing.id } } : {}) },
        select: { kind: true, name: true, reaction: true },
      });
      const warnings = safetyWarnings({ kind, name }, active);
      if (warnings.length) throw new ConflictException({ statusCode: 409, code: "SAFETY_WARNINGS", message: warnings.join(" "), warnings });
    }

    const text = Object.fromEntries(
      TEXT_FIELDS.filter((field) => input[field] !== undefined).map((field) => [field, input[field]?.trim() || null]),
    ) as Partial<Record<(typeof TEXT_FIELDS)[number], string | null>>;
    const saved = await this.prisma.$transaction(async (tx) => {
      const row = existing
        ? await tx.clinicalItem.update({ where: { id: existing.id }, data: { ...text, name, status, startDate, endDate, updatedById: user.id } })
        : await tx.clinicalItem.create({
            data: { ...text, kind, name, status, startDate, endDate, organizationId: user.organizationId, patientId: patient.id, recordedById: user.id },
          });
      await recordAudit(tx, user, existing ? "HEALTH_RECORD_UPDATED" : "HEALTH_RECORD_ADDED", "ClinicalItem", row.id, {
        details: { patientId: patient.id, kind, status, warningsConfirmed: Boolean(input.confirmWarnings) }, ipAddress,
      });
      return row;
    });
    return this.presentItem(saved);
  }

  /* ---------- Lab orders ---------- */

  async labs(patientId: string, user: AuthenticatedUser) {
    await this.patient(patientId, user);
    return (await this.labRows(patientId, user.organizationId)).map((row) => this.presentLab(row));
  }

  private labRows(patientId: string, organizationId: string, portal = false) {
    return this.prisma.labOrder.findMany({
      where: { organizationId, patientId, ...(portal ? { status: "REVIEWED", sharedWithPatient: true } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  private presentLab(row: LabOrder, portal = false) {
    return {
      id: row.id,
      labName: row.labName,
      tests: row.tests,
      diagnosisCodes: row.diagnosisCodes,
      instructions: portal ? null : row.instructions,
      status: row.status,
      results: row.results as unknown as LabResult[],
      resultedAt: row.resultedAt,
      reviewedAt: row.reviewedAt,
      reviewNote: row.reviewNote,
      sharedWithPatient: row.sharedWithPatient,
      cancelReason: row.cancelReason,
      createdAt: row.createdAt,
    };
  }

  private async lab(id: string, user: AuthenticatedUser) {
    const order = await this.prisma.labOrder.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!order) throw new NotFoundException("Lab order not found.");
    return order;
  }

  /** Moves an order on only if it's still in a status that allows it. */
  private async moveLab(id: string, from: string[], data: Prisma.LabOrderUpdateManyMutationInput, action: string, user: AuthenticatedUser, ipAddress?: string) {
    const order = await this.lab(id, user);
    await this.writable(order.patientId, user);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.labOrder.updateMany({ where: { id: order.id, organizationId: user.organizationId, status: { in: from } }, data });
      if (changed.count !== 1) throw new ConflictException("This order can't be changed that way now. Refresh the page.");
      await recordAudit(tx, user, action, "LabOrder", order.id, { details: { patientId: order.patientId }, ipAddress });
    });
    return this.lab(id, user);
  }

  async createLab(patientId: string, input: LabInput, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.writable(patientId, user);
    const tests = [...new Set(input.tests.map((test) => test.trim()).filter(Boolean))];
    if (!tests.length) throw new BadRequestException("Enter at least one test.");
    const order = await this.prisma.$transaction(async (tx) => {
      const row = await tx.labOrder.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          orderedById: user.id,
          tests,
          labName: input.labName?.trim() || null,
          diagnosisCodes: (input.diagnosisCodes ?? []).map((code) => code.trim().toUpperCase()).filter(Boolean),
          instructions: input.instructions?.trim() || null,
        },
      });
      await recordAudit(tx, user, "LAB_ORDERED", "LabOrder", row.id, { details: { patientId: patient.id, tests: tests.length }, ipAddress });
      return row;
    });
    return this.presentLab(order);
  }

  async collectLab(id: string, user: AuthenticatedUser, ipAddress?: string) {
    return this.presentLab(await this.moveLab(id, ["ORDERED"], { status: "COLLECTED" }, "LAB_COLLECTED", user, ipAddress));
  }

  /** Enters results, or corrects them before they're reviewed. */
  async saveResults(id: string, results: LabResult[], user: AuthenticatedUser, ipAddress?: string) {
    const clean = results.map((result) => ({
      name: result.name.trim(),
      value: result.value.trim(),
      unit: result.unit?.trim() || "",
      range: result.range?.trim() || "",
      flag: result.flag,
    })).filter((result) => result.name && result.value);
    if (!clean.length) throw new BadRequestException("Enter at least one result.");
    return this.presentLab(await this.moveLab(id, ["ORDERED", "COLLECTED", "RESULTED"], {
      status: "RESULTED", results: clean as unknown as Prisma.InputJsonValue, resultedAt: new Date(),
    }, "LAB_RESULTED", user, ipAddress));
  }

  async reviewLab(id: string, input: { note?: string; share: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const order = await this.moveLab(id, ["RESULTED"], {
      status: "REVIEWED", reviewedAt: new Date(), reviewedById: user.id, reviewNote: input.note?.trim() || null, sharedWithPatient: input.share,
    }, "LAB_REVIEWED", user, ipAddress);
    if (input.share) await this.notifyShared(order);
    return this.presentLab(order);
  }

  async shareLab(id: string, share: boolean, user: AuthenticatedUser, ipAddress?: string) {
    const before = await this.lab(id, user);
    const order = await this.moveLab(id, ["REVIEWED"], { sharedWithPatient: share }, share ? "LAB_SHARED" : "LAB_UNSHARED", user, ipAddress);
    if (share && !before.sharedWithPatient) await this.notifyShared(order);
    return this.presentLab(order);
  }

  async cancelLab(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    return this.presentLab(await this.moveLab(id, ["ORDERED", "COLLECTED"], { status: "CANCELLED", cancelReason: reason.trim() }, "LAB_CANCELLED", user, ipAddress));
  }

  private async notifyShared(order: LabOrder) {
    const patient = await this.prisma.patient.findUnique({ where: { id: order.patientId }, select: { userId: true } });
    if (!patient?.userId) return;
    await this.notifications.notifyUser(order.organizationId, patient.userId, {
      type: "LAB_RESULT_SHARED",
      title: "New test results are in your health record",
      link: "/dashboard/patient/health-record",
    });
  }

  /* ---------- The patient's own record ---------- */

  async mine(user: AuthenticatedUser) {
    const { id } = await this.own(user);
    const [patient, items, labs] = await Promise.all([
      this.prisma.patient.findUniqueOrThrow({
        where: { id },
        select: {
          id: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, email: true, address: true, city: true, region: true, postalCode: true,
          emergencyContactName: true, emergencyContactRelationship: true, emergencyContactPhone: true, smsOptIn: true,
          allergies: true, medications: true, medicalHistory: true,
        },
      }),
      this.itemRows(id, user.organizationId, true),
      this.labRows(id, user.organizationId, true),
    ]);
    return { patient, items: items.map((item) => this.presentItem(item)), labs: labs.map((lab) => this.presentLab(lab, true)) };
  }

  /** Patients keep their own contact details and emergency contact up to date. */
  async updateMine(input: DetailsInput, user: AuthenticatedUser, ipAddress?: string) {
    const { id } = await this.own(user);
    const current = await this.prisma.patient.findUniqueOrThrow({ where: { id }, select: { phone: true, smsOptIn: true, emergencyContactPhone: true } });
    // A changed number must be valid, and is saved with its country code. One saved earlier stays as it is until it's changed.
    input = { ...input };
    if (input.phone?.trim() && input.phone.trim() !== (current.phone ?? "")) input.phone = requirePhone(input.phone);
    if (input.emergencyContactPhone?.trim() && input.emergencyContactPhone.trim() !== (current.emergencyContactPhone ?? "")) input.emergencyContactPhone = requirePhone(input.emergencyContactPhone, "emergency contact's phone number");
    const fields = ["phone", "address", "city", "region", "postalCode", "emergencyContactName", "emergencyContactRelationship", "emergencyContactPhone"] as const;
    const data: Prisma.PatientUpdateManyMutationInput = Object.fromEntries(fields.filter((field) => input[field] !== undefined).map((field) => [field, input[field]?.trim() || null]));
    const phone = input.phone === undefined ? current.phone : input.phone.trim() || null;
    const digits = (value: string | null) => (value ?? "").replace(/\D/g, "");
    const phoneChanged = digits(phone) !== digits(current.phone);
    // Consent belongs to one number, so a new number needs a new yes.
    const optIn = input.smsOptIn ?? (phoneChanged ? false : current.smsOptIn);
    if (optIn && !phone) throw new BadRequestException("Add a mobile number to get text reminders.");
    if (optIn && (!current.smsOptIn || phoneChanged)) Object.assign(data, { smsOptIn: true, smsConsentAt: new Date(), smsOptedOutAt: null });
    if (!optIn && current.smsOptIn) Object.assign(data, { smsOptIn: false, ...(input.smsOptIn === false ? { smsOptedOutAt: new Date() } : {}) });
    await this.prisma.$transaction(async (tx) => {
      await tx.patient.updateMany({ where: { id, organizationId: user.organizationId }, data });
      await recordAudit(tx, user, "PATIENT_UPDATED_OWN_DETAILS", "Patient", id, { details: { fields: Object.keys(data) }, ipAddress });
    });
    return this.mine(user);
  }

  /* ---------- Downloads ---------- */

  async download(patientId: string | null, user: AuthenticatedUser, ipAddress?: string) {
    const portal = patientId === null;
    const id = portal ? (await this.own(user)).id : (await this.patient(patientId, user)).id;
    const organizationId = user.organizationId;
    const [patient, items, labs, vitals, encounters] = await Promise.all([
      this.prisma.patient.findUniqueOrThrow({ where: { id }, include: { organization: { select: { name: true, phone: true } } } }),
      this.itemRows(id, organizationId, true),
      this.labRows(id, organizationId, portal),
      this.prisma.vitalSigns.findMany({ where: { organizationId, patientId: id }, orderBy: { recordedAt: "desc" } }),
      // Only signed notes: drafts aren't part of the record yet.
      this.prisma.encounter.findMany({
        where: { organizationId, patientId: id, status: { in: [EncounterStatus.SIGNED, EncounterStatus.AMENDED] } },
        include: { provider: { select: { fullName: true } }, diagnoses: { orderBy: { sequence: "asc" } }, amendments: { orderBy: { createdAt: "asc" } } },
        orderBy: { serviceAt: "desc" },
      }),
    ]);
    const bundle = fhirBundle({ patient, items, labs: labs.filter((lab) => lab.status !== "CANCELLED"), vitals, encounters });
    await recordAudit(this.prisma, user, "PATIENT_RECORD_DOWNLOADED", "Patient", id, { details: { format: "FHIR", entries: bundle.entry.length }, ipAddress });
    return { filename: `health-record-${new Date().toISOString().slice(0, 10)}.json`, body: JSON.stringify(bundle, null, 2) };
  }

  /* ---------- Accounting of disclosures ---------- */

  async disclosures(patientId: string, user: AuthenticatedUser) {
    await this.patient(patientId, user);
    const rows = await this.prisma.disclosure.findMany({ where: { organizationId: user.organizationId, patientId }, orderBy: [{ disclosedOn: "desc" }, { createdAt: "desc" }] });
    return rows.map((row) => ({
      id: row.id, disclosedOn: row.disclosedOn.toISOString().slice(0, 10), recipient: row.recipient, recipientAddress: row.recipientAddress,
      purpose: row.purpose, description: row.description, voidReason: row.voidReason, voidedAt: row.voidedAt, createdAt: row.createdAt,
    }));
  }

  async addDisclosure(
    patientId: string,
    input: { disclosedOn: string; recipient: string; recipientAddress?: string; purpose: string; description: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const patient = await this.writable(patientId, user);
    const disclosedOn = this.date(input.disclosedOn, "The date");
    if (!disclosedOn || disclosedOn.getTime() > Date.now() + 86_400_000) throw new BadRequestException("Enter the date it was sent (not in the future).");
    const [recipient, purpose, description] = [input.recipient.trim(), input.purpose.trim(), input.description.trim()];
    if (!recipient || !purpose || !description) throw new BadRequestException("Enter who received it, why, and what was sent.");
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.disclosure.create({
        data: { organizationId: user.organizationId, patientId: patient.id, disclosedOn, recipient, recipientAddress: input.recipientAddress?.trim() || null, purpose, description, createdById: user.id },
      });
      await recordAudit(tx, user, "DISCLOSURE_RECORDED", "Disclosure", row.id, { details: { patientId: patient.id }, ipAddress });
    });
    return this.disclosures(patientId, user);
  }

  async voidDisclosure(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.prisma.disclosure.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!row) throw new NotFoundException("Entry not found.");
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.disclosure.updateMany({ where: { id, organizationId: user.organizationId, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason.trim() } });
      if (changed.count !== 1) throw new ConflictException("This entry was already voided.");
      await recordAudit(tx, user, "DISCLOSURE_VOIDED", "Disclosure", id, { ipAddress });
    });
    return this.disclosures(row.patientId, user);
  }
}
