// API › Clinical care › clinical · business logic (service) · used by: Doctor and Patient (health record)
// What it does: Letters for patients from templates: smart fields are filled from the record, blanks (***) must be completed, and the letter is kept on the patient's record and printed on letterhead.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { zonedParts } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** Built-in letter templates. Practices add their own; *** marks a blank to complete. */
export const STARTER_LETTERS = [
  {
    key: "work-excuse",
    name: "Work or school excuse",
    title: "Work/School Excuse",
    body: "To whom it may concern,\n\n{patient.name} (date of birth {patient.dob}) was seen in our office on {today}.\n\nPlease excuse {patient.firstName} from work/school from *** through ***. {patient.firstName} may return on *** with the following restrictions: ***.\n\nPlease contact our office at {practice.phone} with any questions.",
  },
  {
    key: "return-to-activity",
    name: "Return to work or activity",
    title: "Clearance to Return",
    body: "To whom it may concern,\n\n{patient.name} (date of birth {patient.dob}) is under my care and may return to *** on *** without restrictions / with the following restrictions: ***.\n\nThese restrictions apply until ***.",
  },
  {
    key: "referral",
    name: "Referral letter",
    title: "Referral",
    body: "Dear Dr. ***,\n\nThank you for seeing {patient.name} (date of birth {patient.dob}), whom I am referring for evaluation and management of ***.\n\nRelevant history: ***\nCurrent medications: ***\nAllergies: {patient.allergies}\n\nI would appreciate your assessment and recommendations. Please send your findings to our office at {practice.address}.",
  },
  {
    key: "medical-necessity",
    name: "Letter of medical necessity",
    title: "Letter of Medical Necessity",
    body: "To: *** (insurance plan)\nRe: {patient.name}, date of birth {patient.dob}, member ID {patient.memberId}\n\nI am writing to request coverage of *** for my patient, {patient.name}, who is being treated for *** (ICD-10: ***).\n\nClinical history: ***\nTreatments tried and outcomes: ***\n\nIn my professional opinion, *** is medically necessary because ***. Without it, the patient is at risk of ***.\n\nPlease contact me at {practice.phone} if you need further information.",
  },
  {
    key: "general",
    name: "To whom it may concern",
    title: "Letter",
    body: "To whom it may concern,\n\nI am writing on behalf of my patient, {patient.name} (date of birth {patient.dob}).\n\n***",
  },
];

const FIELDS = [
  "{patient.name}", "{patient.firstName}", "{patient.dob}", "{patient.allergies}", "{patient.memberId}",
  "{provider.name}", "{provider.specialty}", "{provider.npi}",
  "{practice.name}", "{practice.address}", "{practice.phone}", "{today}",
];

const formatDob = (date: Date | null) =>
  date ? new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(date) : "***";

/**
 * Letters for patients from templates: smart fields are filled from the record,
 * blanks (***) must be completed, and the letter is kept on the patient's record
 * and printed on letterhead. Clinicians write letters; patients see shared ones.
 */
@Injectable()
export class LettersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Templates ---------- */

  async templates(user: AuthenticatedUser) {
    const custom = await this.prisma.letterTemplate.findMany({ where: { organizationId: user.organizationId }, orderBy: { name: "asc" } });
    return {
      templates: [
        ...STARTER_LETTERS.map((starter) => ({ id: `starter:${starter.key}`, name: starter.name, title: starter.title, body: starter.body, builtIn: true })),
        ...custom.map((template) => ({ id: template.id, name: template.name, title: template.title, body: template.body, builtIn: false })),
      ],
      fields: FIELDS,
    };
  }

  private cleanTemplate(input: { name?: string; title?: string; body?: string }) {
    const name = input.name?.trim() ?? "";
    const title = input.title?.trim() ?? "";
    const body = input.body?.replace(/\r\n/g, "\n").trim() ?? "";
    if (!name || name.length > 80) throw new BadRequestException("Name the template (up to 80 characters).");
    if (!title || title.length > 120) throw new BadRequestException("Give the letter a heading (up to 120 characters).");
    if (!body || body.length > 20_000) throw new BadRequestException("Write the letter text (up to 20,000 characters).");
    return { name, title, body };
  }

  async createTemplate(input: { name?: string; title?: string; body?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const data = this.cleanTemplate(input);
    if ((await this.prisma.letterTemplate.count({ where: { organizationId: user.organizationId } })) >= 200) {
      throw new BadRequestException("The practice has 200 letter templates. Remove some first.");
    }
    const template = await this.prisma.letterTemplate.create({ data: { ...data, organizationId: user.organizationId, createdById: user.id } });
    await recordAudit(this.prisma, user, "LETTER_TEMPLATE_CREATED", "LetterTemplate", template.id, { ipAddress });
    return template;
  }

  async updateTemplate(id: string, input: { name?: string; title?: string; body?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.letterTemplate.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!existing) throw new NotFoundException("Template not found.");
    const data = this.cleanTemplate({ name: input.name ?? existing.name, title: input.title ?? existing.title, body: input.body ?? existing.body });
    const template = await this.prisma.letterTemplate.update({ where: { id }, data });
    await recordAudit(this.prisma, user, "LETTER_TEMPLATE_UPDATED", "LetterTemplate", id, { ipAddress });
    return template;
  }

  async removeTemplate(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const removed = await this.prisma.letterTemplate.deleteMany({ where: { id, organizationId: user.organizationId } });
    if (!removed.count) throw new NotFoundException("Template not found.");
    await recordAudit(this.prisma, user, "LETTER_TEMPLATE_DELETED", "LetterTemplate", id, { ipAddress });
    return { removed: true };
  }

  /* ---------- Drafting ---------- */

  /** Fills a template's smart fields for one patient; the clinician edits the result before saving. */
  async draft(templateId: string, patientId: string, user: AuthenticatedUser) {
    let template: { title: string; body: string } | null = null;
    if (templateId.startsWith("starter:")) {
      template = STARTER_LETTERS.find((starter) => `starter:${starter.key}` === templateId) ?? null;
    } else {
      template = await this.prisma.letterTemplate.findFirst({ where: { id: templateId, organizationId: user.organizationId }, select: { title: true, body: true } });
    }
    if (!template) throw new NotFoundException("Template not found.");
    const values = await this.values(patientId, user);
    let body = template.body;
    for (const [field, value] of Object.entries(values)) body = body.split(field).join(value);
    return { title: template.title, body };
  }

  private async values(patientId: string, user: AuthenticatedUser) {
    const [patient, organization, provider] = await Promise.all([
      this.prisma.patient.findFirst({
        where: { id: patientId, organizationId: user.organizationId },
        select: { firstName: true, lastName: true, dateOfBirth: true, allergies: true, policies: { where: { isPrimary: true }, take: 1, select: { memberId: true } } },
      }),
      this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, timezone: true } }),
      this.prisma.provider.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { fullName: true, specialty: true, npi: true } }),
    ]);
    if (!patient) throw new NotFoundException("Patient not found.");
    const today = new Intl.DateTimeFormat("en-US", { timeZone: organization?.timezone ?? "America/New_York", month: "long", day: "numeric", year: "numeric" }).format(new Date());
    const address = [organization?.streetAddress, [organization?.city, organization?.region].filter(Boolean).join(", "), organization?.postalCode].filter(Boolean).join(" ");
    return {
      "{patient.name}": `${patient.firstName} ${patient.lastName}`,
      "{patient.firstName}": patient.firstName,
      "{patient.dob}": formatDob(patient.dateOfBirth),
      "{patient.allergies}": patient.allergies?.trim() || "None recorded",
      "{patient.memberId}": patient.policies[0]?.memberId ?? "***",
      "{provider.name}": provider?.fullName ?? "***",
      "{provider.specialty}": provider?.specialty ?? "***",
      "{provider.npi}": provider?.npi ?? "***",
      "{practice.name}": organization?.name ?? "",
      "{practice.address}": address || "***",
      "{practice.phone}": organization?.phone ?? "***",
      "{today}": today,
    };
  }

  /* ---------- Letters on the record ---------- */

  private present(letter: { id: string; title: string; body: string; sharedWithPatient: boolean; createdAt: Date; providerId: string | null; authorId: string }, names: Map<string, string>) {
    return {
      id: letter.id,
      title: letter.title,
      body: letter.body,
      sharedWithPatient: letter.sharedWithPatient,
      createdAt: letter.createdAt,
      author: names.get(letter.authorId) ?? "Former staff member",
    };
  }

  private async authorNames(ids: string[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, firstName: true, lastName: true, email: true } });
    return new Map(users.map((row) => [row.id, [row.firstName, row.lastName].filter(Boolean).join(" ") || row.email]));
  }

  async list(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const letters = await this.prisma.patientLetter.findMany({ where: { organizationId: user.organizationId, patientId }, orderBy: { createdAt: "desc" } });
    const names = await this.authorNames(letters.map((letter) => letter.authorId));
    return { letters: letters.map((letter) => this.present(letter, names)) };
  }

  async create(patientId: string, input: { title?: string; body?: string; sharedWithPatient?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true, userId: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const title = input.title?.trim() ?? "";
    const body = input.body?.replace(/\r\n/g, "\n").trim() ?? "";
    if (!title || title.length > 120) throw new BadRequestException("Give the letter a heading (up to 120 characters).");
    if (!body || body.length > 20_000) throw new BadRequestException("Write the letter (up to 20,000 characters).");
    const blanks = (body.match(/\*\*\*/g) ?? []).length;
    if (blanks) throw new BadRequestException(`Fill in the ${blanks} blank${blanks === 1 ? "" : "s"} marked *** before saving.`);
    if (/\{(patient|provider|practice)\.[a-zA-Z]+\}|\{today\}/.test(body)) throw new BadRequestException("Some fields weren't filled in. Start from a template, or replace the {…} fields.");
    const provider = await this.prisma.provider.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    const letter = await this.prisma.patientLetter.create({
      data: { organizationId: user.organizationId, patientId, title, body, providerId: provider?.id ?? null, authorId: user.id, sharedWithPatient: Boolean(input.sharedWithPatient) },
    });
    await recordAudit(this.prisma, user, "PATIENT_LETTER_CREATED", "PatientLetter", letter.id, { details: { patientId, shared: letter.sharedWithPatient }, ipAddress });
    if (letter.sharedWithPatient && patient.userId) await this.notifyShared(user.organizationId, patient.userId);
    return this.present(letter, await this.authorNames([user.id]));
  }

  private notifyShared(organizationId: string, userId: string) {
    return this.notifications.notifyUser(organizationId, userId, {
      type: "LETTER_SHARED",
      title: "Your care team shared a letter with you",
      body: "Open Documents in the patient portal to view or print it.",
      link: "/dashboard/patient/documents",
    });
  }

  async setShared(id: string, shared: boolean, user: AuthenticatedUser, ipAddress?: string) {
    const letter = await this.prisma.patientLetter.findFirst({ where: { id, organizationId: user.organizationId }, include: { patient: { select: { userId: true } } } });
    if (!letter) throw new NotFoundException("Letter not found.");
    const updated = await this.prisma.patientLetter.update({ where: { id }, data: { sharedWithPatient: shared } });
    await recordAudit(this.prisma, user, "PATIENT_LETTER_SHARING", "PatientLetter", id, { details: { shared }, ipAddress });
    if (shared && !letter.sharedWithPatient && letter.patient.userId) await this.notifyShared(user.organizationId, letter.patient.userId);
    return this.present(updated, await this.authorNames([updated.authorId]));
  }

  async remove(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const letter = await this.prisma.patientLetter.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true, authorId: true } });
    if (!letter) throw new NotFoundException("Letter not found.");
    if (letter.authorId !== user.id) throw new ForbiddenException("Only the clinician who wrote the letter can delete it.");
    await this.prisma.patientLetter.delete({ where: { id } });
    await recordAudit(this.prisma, user, "PATIENT_LETTER_DELETED", "PatientLetter", id, { ipAddress });
    return { removed: true };
  }

  /** Letter plus letterhead details for printing. Patients only get letters shared with them. */
  async printable(id: string, user: AuthenticatedUser) {
    const letter = await this.prisma.patientLetter.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
        ...(user.role === UserRole.PATIENT ? { sharedWithPatient: true, patient: { userId: user.id } } : {}),
      },
      include: { patient: { select: { id: true, firstName: true, lastName: true } } },
    });
    if (!letter) throw new NotFoundException("Letter not found.");
    const [organization, provider, names] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, contactEmail: true, timezone: true } }),
      letter.providerId ? this.prisma.provider.findFirst({ where: { id: letter.providerId, organizationId: user.organizationId }, select: { fullName: true, specialty: true, npi: true, qualifications: true } }) : null,
      this.authorNames([letter.authorId]),
    ]);
    if (user.role !== UserRole.PATIENT) await recordAudit(this.prisma, user, "PATIENT_LETTER_VIEWED", "PatientLetter", id, {});
    return {
      ...this.present(letter, names),
      date: zonedParts(letter.createdAt, organization?.timezone ?? "America/New_York").date,
      patient: letter.patient,
      practice: organization,
      signer: provider ?? { fullName: names.get(letter.authorId) ?? "", specialty: null, npi: null, qualifications: null },
    };
  }

  /** The patient's shared letters, for the portal. */
  async mine(user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) return { letters: [] };
    const letters = await this.prisma.patientLetter.findMany({ where: { organizationId: user.organizationId, patientId: patient.id, sharedWithPatient: true }, orderBy: { createdAt: "desc" } });
    const names = await this.authorNames(letters.map((letter) => letter.authorId));
    return { letters: letters.map((letter) => ({ id: letter.id, title: letter.title, createdAt: letter.createdAt, author: names.get(letter.authorId) ?? "" })) };
  }
}
