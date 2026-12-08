// API › Clinical care › encounters · business logic (service) · used by: Doctor and Biller
// What it does: Encounters (visits): create, write and sign the note, add codes, and hand signed visits to billing.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, CodingStatus, EncounterStatus, PatientStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { pageAfter } from "../../platform/common/paging";
import { PrismaService } from "../../platform/prisma/prisma.service";
import {
  displayCode,
  isCptFormat,
  isHcpcsFormat,
  isIcd10cmFormat,
  isModifierFormat,
  normalizeCode,
} from "./code-format";
import { CodeSetService } from "./code-set.service";
import {
  AmendEncounterDto,
  CodingAnswerDto,
  CodingQueryDto,
  CreateEncounterDto,
  ListEncountersDto,
  SetDiagnosesDto,
  SetProceduresDto,
  UpdateEncounterNoteDto,
} from "./dto/encounter.dto";

const SIGNED_STATUSES: EncounterStatus[] = [EncounterStatus.SIGNED, EncounterStatus.AMENDED];
/** Coders may change codes while coding is under way, never after it is approved. */
const CODER_EDITABLE: CodingStatus[] = [CodingStatus.READY_FOR_CODING, CodingStatus.IN_REVIEW, CodingStatus.QUERY_OPEN];
/** A draft older than this after the visit is flagged as late documentation. */
const LATE_DOCUMENTATION_HOURS = 24;
const NOTE_FIELDS = ["chiefComplaint", "clinicalNote", "assessment", "plan"] as const;

type NoteFields = Record<(typeof NOTE_FIELDS)[number], string | null>;
export type EncounterCheck = { level: "error" | "warning"; message: string };

const personName = { select: { firstName: true, lastName: true } } as const;

const summarySelect = {
  id: true,
  serviceAt: true,
  status: true,
  codingStatus: true,
  chiefComplaint: true,
  appointmentId: true,
  signedAt: true,
  codedAt: true,
  updatedAt: true,
  patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true } },
  provider: { select: { id: true, fullName: true, userId: true } },
  _count: { select: { diagnoses: true, procedures: true } },
  codingQueries: { where: { answeredAt: null }, select: { id: true } },
} satisfies Prisma.EncounterSelect;

const detailInclude = {
  patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, allergies: true } },
  provider: { select: { id: true, fullName: true, specialty: true, userId: true, npi: true } },
  appointment: { select: { id: true, startsAt: true, visitType: true, reason: true, status: true } },
  signedBy: personName,
  codedBy: personName,
  cosigner: personName,
  diagnoses: { orderBy: { sequence: "asc" } },
  procedures: { orderBy: { createdAt: "asc" } },
  amendments: { orderBy: { createdAt: "desc" }, include: { author: personName } },
  codingQueries: { orderBy: { createdAt: "asc" }, include: { askedBy: personName, answeredBy: personName } },
  followUps: { orderBy: { dueDate: "asc" }, select: { id: true, dueDate: true, reason: true, status: true } },
} satisfies Prisma.EncounterInclude;

type EncounterDetail = Prisma.EncounterGetPayload<{ include: typeof detailInclude }>;

@Injectable()
export class EncounterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codeSets: CodeSetService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Access ---------- */

  private isDoctor(user: AuthenticatedUser) {
    return user.role === UserRole.DOCTOR;
  }

  /** Coders work the coding queue; clinicians never approve their own coding. */
  private isCoder(user: AuthenticatedUser) {
    return !this.isDoctor(user) && user.permissions.includes(Permission.CodingApprove);
  }

  /**
   * Doctors read the organization's encounters (care team) and write their own.
   * Billing reads signed encounters only: drafts are not yet part of the record.
   */
  private readScope(user: AuthenticatedUser): Prisma.EncounterWhereInput {
    const base = { organizationId: user.organizationId };
    if (this.isDoctor(user)) return base;
    if (user.permissions.includes(Permission.EncountersRead)) return { ...base, status: { in: SIGNED_STATUSES } };
    throw new ForbiddenException("You do not have access to clinical encounters.");
  }

  private async ownProviderId(user: AuthenticatedUser): Promise<string> {
    const provider = await this.prisma.provider.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!provider) {
      throw new ForbiddenException("Your account isn't linked to a provider record. Ask an administrator to link it in Providers.");
    }
    return provider.id;
  }

  private async load(id: string, user: AuthenticatedUser): Promise<EncounterDetail> {
    const encounter = await this.prisma.encounter.findFirst({ where: { id, ...this.readScope(user) }, include: detailInclude });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    return encounter;
  }

  private assertAuthor(encounter: EncounterDetail, user: AuthenticatedUser) {
    if (!this.isDoctor(user) || encounter.provider.userId !== user.id) {
      throw new ForbiddenException("Only the encounter's own clinician can change its documentation.");
    }
  }

  /* ---------- Reads ---------- */

  async list(query: ListEncountersDto, user: AuthenticatedUser) {
    const awaiting = this.isDoctor(user) && query.awaitingMyCosign === true;
    const mine = !awaiting && this.isDoctor(user) && (query.mine ?? !query.patientId);
    const rows = await this.prisma.encounter.findMany({
      where: {
        NOT: { id: query.after },
        ...this.readScope(user),
        ...(mine ? { provider: { userId: user.id } } : {}),
        ...(awaiting ? { cosignerId: user.id, cosignedAt: null, status: { in: SIGNED_STATUSES } } : {}),
        ...(query.patientId ? { patientId: query.patientId } : {}),
        ...(query.providerId ? { providerId: query.providerId } : {}),
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.codingStatus?.length ? { codingStatus: { in: query.codingStatus } } : {}),
      },
      select: summarySelect,
      orderBy: [{ serviceAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.encounter, user.organizationId, query.after, query.limit)),
    });
    return rows.map(({ _count, codingQueries, provider, ...row }) => ({
      ...row,
      provider: { id: provider.id, fullName: provider.fullName, isMine: provider.userId === user.id },
      diagnosisCount: _count.diagnoses,
      procedureCount: _count.procedures,
      openQueries: codingQueries.length,
    }));
  }

  async get(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    // Access to clinical documentation is logged (identifiers only).
    await recordAudit(this.prisma, user, "ENCOUNTER_VIEWED", "Encounter", encounter.id, { ipAddress });
    return this.present(encounter, user);
  }

  /** The coding queue counts, for the billing workspace. */
  async codingSummary(user: AuthenticatedUser) {
    const groups = await this.prisma.encounter.groupBy({
      by: ["codingStatus"],
      where: { ...this.readScope(user), status: { in: SIGNED_STATUSES } },
      _count: { _all: true },
    });
    const counts = Object.fromEntries(Object.values(CodingStatus).map((status) => [status, 0])) as Record<CodingStatus, number>;
    for (const group of groups) counts[group.codingStatus] = group._count._all;
    return { counts, codeSets: await this.codeSets.status() };
  }

  /** A doctor's incomplete documentation: visits without notes, late drafts, open coder questions. */
  async attention(user: AuthenticatedUser) {
    if (!this.isDoctor(user)) throw new ForbiddenException("Documentation alerts are for clinicians.");
    const providerId = await this.ownProviderId(user);
    const now = new Date();
    const since = new Date(now.getTime() - 30 * 86_400_000);

    const [undocumented, drafts, queries] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          organizationId: user.organizationId,
          providerId,
          encounter: null,
          startsAt: { gte: since, lt: now },
          status: { in: [AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_PROGRESS, AppointmentStatus.COMPLETED] },
        },
        select: { id: true, startsAt: true, status: true, visitType: true, patient: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { startsAt: "asc" },
        take: 25,
      }),
      this.prisma.encounter.findMany({
        where: { organizationId: user.organizationId, providerId, status: EncounterStatus.OPEN },
        select: { id: true, serviceAt: true, chiefComplaint: true, patient: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { serviceAt: "asc" },
        take: 25,
      }),
      this.prisma.codingQuery.findMany({
        where: { organizationId: user.organizationId, answeredAt: null, encounter: { providerId } },
        select: {
          id: true,
          question: true,
          createdAt: true,
          askedBy: personName,
          encounter: { select: { id: true, serviceAt: true, patient: { select: { firstName: true, lastName: true } } } },
        },
        orderBy: { createdAt: "asc" },
        take: 25,
      }),
    ]);

    const lateBefore = now.getTime() - LATE_DOCUMENTATION_HOURS * 3_600_000;
    return {
      undocumentedVisits: undocumented,
      drafts: drafts.map((draft) => ({ ...draft, late: draft.serviceAt.getTime() < lateBefore })),
      openQueries: queries,
    };
  }

  /* ---------- Clinician documentation ---------- */

  async create(dto: CreateEncounterDto, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.isDoctor(user)) throw new ForbiddenException("Encounters are started by the treating clinician.");
    const providerId = await this.ownProviderId(user);

    if (dto.appointmentId) {
      const appointment = await this.prisma.appointment.findFirst({
        where: { id: dto.appointmentId, organizationId: user.organizationId },
        select: {
          id: true, providerId: true, patientId: true, status: true, startsAt: true, checkedInAt: true, startedAt: true,
          encounter: { select: { id: true } },
        },
      });
      if (!appointment) throw new NotFoundException("Appointment not found.");
      if (appointment.providerId !== providerId) throw new ForbiddenException("You can only document visits on your own schedule.");
      if (appointment.encounter) return this.get(appointment.encounter.id, user, ipAddress);
      const startable: AppointmentStatus[] = [AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_PROGRESS, AppointmentStatus.COMPLETED];
      if (!startable.includes(appointment.status)) {
        throw new BadRequestException("Check the patient in before starting the encounter.");
      }

      const created = await this.prisma.$transaction(async (tx) => {
        const encounter = await tx.encounter.create({
          data: {
            organizationId: user.organizationId,
            appointmentId: appointment.id,
            patientId: appointment.patientId,
            providerId,
            serviceAt: appointment.startedAt ?? appointment.checkedInAt ?? appointment.startsAt,
          },
          select: { id: true },
        });
        // Starting the note starts the visit.
        if (appointment.status === AppointmentStatus.CHECKED_IN) {
          await tx.appointment.update({
            where: { id: appointment.id },
            data: { status: AppointmentStatus.IN_PROGRESS, startedAt: new Date() },
          });
        }
        await recordAudit(tx, user, "ENCOUNTER_CREATED", "Encounter", encounter.id, { details: { fromAppointment: true }, ipAddress });
        return encounter;
      });
      return this.get(created.id, user);
    }

    if (!dto.patientId) throw new BadRequestException("Choose the visit or the patient for this encounter.");
    const patient = await this.prisma.patient.findFirst({
      where: { id: dto.patientId, organizationId: user.organizationId },
      select: { id: true, status: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    if (patient.status !== PatientStatus.ACTIVE) throw new BadRequestException("This patient's record isn't active.");
    const serviceAt = dto.serviceAt ? new Date(dto.serviceAt) : new Date();
    if (serviceAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException("An encounter can't be dated in the future.");

    const created = await this.prisma.encounter.create({
      data: { organizationId: user.organizationId, patientId: patient.id, providerId, serviceAt },
      select: { id: true },
    });
    await recordAudit(this.prisma, user, "ENCOUNTER_CREATED", "Encounter", created.id, { details: { fromAppointment: false }, ipAddress });
    return this.get(created.id, user);
  }

  async updateNote(id: string, dto: UpdateEncounterNoteDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    this.assertAuthor(encounter, user);
    if (encounter.status !== EncounterStatus.OPEN) {
      throw new BadRequestException("This encounter is signed. Use an amendment to change it.");
    }
    const changes = this.noteChanges(encounter, dto);
    if (Object.keys(changes).length) {
      await this.prisma.encounter.update({ where: { id: encounter.id }, data: changes });
      await recordAudit(this.prisma, user, "ENCOUNTER_NOTE_UPDATED", "Encounter", encounter.id, {
        details: { fields: Object.keys(changes) },
        ipAddress,
      });
    }
    return this.present(await this.load(id, user), user);
  }

  async sign(id: string, user: AuthenticatedUser, ipAddress?: string, requestedCosignerId?: string) {
    const encounter = await this.load(id, user);
    this.assertAuthor(encounter, user);
    if (encounter.status !== EncounterStatus.OPEN) throw new BadRequestException("This encounter is already signed.");
    const errors = this.signChecks(encounter).filter((check) => check.level === "error");
    if (errors.length) throw new BadRequestException(errors.map((check) => check.message).join(" "));
    const cosignerId = await this.resolveCosigner(encounter, user, requestedCosignerId);

    const now = new Date();
    // Conditional on OPEN so a double submit can't sign twice.
    const updated = await this.prisma.encounter.updateMany({
      where: { id: encounter.id, status: EncounterStatus.OPEN },
      data: {
        status: EncounterStatus.SIGNED,
        signedAt: now,
        signedById: user.id,
        // A note waiting for a co-signature isn't sent to billing yet.
        codingStatus: cosignerId ? CodingStatus.NOT_READY : CodingStatus.READY_FOR_CODING,
        ...(cosignerId ? { cosignerId, cosignRequestedAt: now, cosignedAt: null } : {}),
      },
    });
    if (updated.count !== 1) throw new ConflictException("This encounter was just signed.");
    await recordAudit(this.prisma, user, "ENCOUNTER_SIGNED", "Encounter", encounter.id, { details: cosignerId ? { cosignRequested: true } : undefined, ipAddress });
    if (cosignerId) {
      await this.notifications.notifyUser(user.organizationId, cosignerId, {
        type: "COSIGN_REQUESTED",
        title: "Note waiting for your co-signature",
        body: `${encounter.provider.fullName} signed a visit from ${this.day(encounter.serviceAt)} and asked you to co-sign.`,
        link: `/dashboard/encounters/${encounter.id}`,
      });
    } else {
      await this.notifyReadyForCoding(encounter, user);
    }
    return this.present(await this.load(id, user), user);
  }

  private notifyReadyForCoding(encounter: EncounterDetail, user: AuthenticatedUser) {
    return this.notifications.notifyRoles(user.organizationId, [UserRole.BILLING_SPECIALIST], {
      type: "ENCOUNTER_SIGNED",
      title: "Encounter ready for coding",
      body: `${encounter.provider.fullName} signed a visit from ${this.day(encounter.serviceAt)}.`,
      link: `/dashboard/encounters/${encounter.id}`,
    });
  }

  /**
   * Supervised providers (students, residents, associates) always need their
   * supervisor's co-signature; anyone else may ask a colleague.
   */
  private async resolveCosigner(encounter: EncounterDetail, user: AuthenticatedUser, requested?: string): Promise<string | null> {
    const author = await this.prisma.provider.findFirst({
      where: { id: encounter.provider.id, organizationId: user.organizationId },
      select: { supervisorProviderId: true },
    });
    if (author?.supervisorProviderId) {
      const supervisor = await this.prisma.provider.findFirst({
        where: { id: author.supervisorProviderId, organizationId: user.organizationId },
        select: { userId: true, fullName: true, user: { select: { status: true, role: true } } },
      });
      if (!supervisor?.userId || supervisor.user?.status !== "ACTIVE" || supervisor.user.role !== UserRole.DOCTOR) {
        throw new BadRequestException("Your notes need your supervisor's co-signature, but their account isn't active. Ask an administrator to update your supervisor in Providers.");
      }
      return supervisor.userId;
    }
    if (!requested) return null;
    if (requested === user.id) throw new BadRequestException("Choose someone else to co-sign.");
    const colleague = await this.prisma.user.findFirst({
      where: { id: requested, organizationId: user.organizationId, role: UserRole.DOCTOR, status: "ACTIVE" },
      select: { id: true },
    });
    if (!colleague) throw new BadRequestException("Choose an active clinician to co-sign.");
    return colleague.id;
  }

  /** Clinicians who can be asked to co-sign. */
  async cosigners(user: AuthenticatedUser) {
    const doctors = await this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: UserRole.DOCTOR, status: "ACTIVE", id: { not: user.id } },
      select: { id: true, firstName: true, lastName: true, providerProfile: { select: { fullName: true, specialty: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });
    const own = await this.prisma.provider.findFirst({
      where: { userId: user.id, organizationId: user.organizationId },
      select: { supervisorProviderId: true },
    });
    const supervisor = own?.supervisorProviderId
      ? await this.prisma.provider.findFirst({ where: { id: own.supervisorProviderId, organizationId: user.organizationId }, select: { userId: true, fullName: true } })
      : null;
    return {
      cosigners: doctors.map((doctor) => ({
        id: doctor.id,
        name: doctor.providerProfile?.fullName ?? [doctor.firstName, doctor.lastName].filter(Boolean).join(" "),
        specialty: doctor.providerProfile?.specialty ?? null,
      })),
      requiredCosigner: supervisor?.userId ? { id: supervisor.userId, name: supervisor.fullName } : null,
    };
  }

  /** The co-signer confirms a supervised note; it then goes to billing. */
  async cosign(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    if (encounter.cosignerId !== user.id) throw new ForbiddenException("Only the clinician asked to co-sign can co-sign this note.");
    if (!SIGNED_STATUSES.includes(encounter.status)) throw new BadRequestException("The note must be signed before it can be co-signed.");
    if (encounter.cosignedAt) throw new BadRequestException("This note is already co-signed.");
    const sendToBilling = encounter.codingStatus === CodingStatus.NOT_READY;
    const updated = await this.prisma.encounter.updateMany({
      where: { id: encounter.id, cosignerId: user.id, cosignedAt: null },
      data: { cosignedAt: new Date(), ...(sendToBilling ? { codingStatus: CodingStatus.READY_FOR_CODING } : {}) },
    });
    if (updated.count !== 1) throw new ConflictException("This note was just co-signed.");
    await recordAudit(this.prisma, user, "ENCOUNTER_COSIGNED", "Encounter", encounter.id, { ipAddress });
    if (encounter.provider.userId) {
      await this.notifications.notifyUser(user.organizationId, encounter.provider.userId, {
        type: "ENCOUNTER_COSIGNED",
        title: "Your note was co-signed",
        body: `Your visit note from ${this.day(encounter.serviceAt)} was co-signed.`,
        link: `/dashboard/encounters/${encounter.id}`,
      });
    }
    if (sendToBilling) await this.notifyReadyForCoding(encounter, user);
    return this.present(await this.load(id, user), user);
  }

  /** The patient's earlier signed notes, to copy forward into this draft. */
  async previousNotes(id: string, user: AuthenticatedUser) {
    const encounter = await this.load(id, user);
    this.assertAuthor(encounter, user);
    const rows = await this.prisma.encounter.findMany({
      where: {
        organizationId: user.organizationId,
        patientId: encounter.patient.id,
        id: { not: encounter.id },
        status: { in: SIGNED_STATUSES },
        serviceAt: { lte: encounter.serviceAt },
      },
      orderBy: { serviceAt: "desc" },
      take: 5,
      select: {
        id: true,
        serviceAt: true,
        chiefComplaint: true,
        clinicalNote: true,
        assessment: true,
        plan: true,
        provider: { select: { fullName: true } },
        appointment: { select: { visitType: true } },
        diagnoses: { orderBy: { sequence: "asc" }, select: { code: true, codeSystem: true, description: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      serviceAt: row.serviceAt,
      provider: row.provider.fullName,
      visitType: row.appointment?.visitType ?? null,
      chiefComplaint: row.chiefComplaint,
      clinicalNote: row.clinicalNote,
      assessment: row.assessment,
      plan: row.plan,
      diagnoses: row.diagnoses.map((diagnosis) => ({ code: diagnosis.code, display: displayCode(diagnosis.codeSystem, diagnosis.code), description: diagnosis.description })),
    }));
  }

  /** Changes to a signed note keep the replaced text and the reason. */
  async amend(id: string, dto: AmendEncounterDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    this.assertAuthor(encounter, user);
    if (!SIGNED_STATUSES.includes(encounter.status)) {
      throw new BadRequestException("Drafts are edited directly; amendments are for signed encounters.");
    }
    const changes = this.noteChanges(encounter, dto);
    if (!Object.keys(changes).length) throw new BadRequestException("The amendment doesn't change anything.");
    if (!(changes.clinicalNote ?? encounter.clinicalNote) && !(changes.assessment ?? encounter.assessment)) {
      throw new BadRequestException("A signed encounter must keep a note or an assessment.");
    }

    const previous = Object.fromEntries(NOTE_FIELDS.map((field) => [field, encounter[field]])) as NoteFields;
    const reopensCoding = encounter.codingStatus === CodingStatus.CODED;
    await this.prisma.$transaction(async (tx) => {
      await tx.encounterAmendment.create({
        data: { organizationId: user.organizationId, encounterId: encounter.id, authorId: user.id, reason: dto.reason.trim(), previous },
      });
      await tx.encounter.update({
        where: { id: encounter.id },
        data: {
          ...changes,
          status: EncounterStatus.AMENDED,
          // Approved coding no longer matches the documentation it was based on.
          ...(reopensCoding ? { codingStatus: CodingStatus.IN_REVIEW, codedAt: null, codedById: null } : {}),
        },
      });
      if (encounter.cosignerId && encounter.cosignedAt) {
        await tx.encounter.update({ where: { id: encounter.id }, data: { cosignedAt: null, cosignRequestedAt: new Date() } });
      }
      await recordAudit(tx, user, "ENCOUNTER_AMENDED", "Encounter", encounter.id, {
        details: { fields: Object.keys(changes), reopenedCoding: reopensCoding },
        ipAddress,
      });
    });
    if (encounter.cosignerId) {
      await this.notifications.notifyUser(user.organizationId, encounter.cosignerId, {
        type: "COSIGN_REQUESTED",
        title: "Amended note needs your co-signature",
        body: `${encounter.provider.fullName} amended a visit note from ${this.day(encounter.serviceAt)}.`,
        link: `/dashboard/encounters/${encounter.id}`,
      });
    }
    if (encounter.codingStatus !== CodingStatus.NOT_READY) {
      await this.notifications.notifyRoles(user.organizationId, [UserRole.BILLING_SPECIALIST], {
        type: "ENCOUNTER_AMENDED",
        title: reopensCoding ? "Coded encounter amended · review codes" : "Encounter amended",
        body: `${encounter.provider.fullName} amended a visit from ${this.day(encounter.serviceAt)}.`,
        link: `/dashboard/encounters/${encounter.id}`,
      });
    }
    return this.present(await this.load(id, user), user);
  }

  /* ---------- Codes (clinician while drafting, coder during review) ---------- */

  /** Who is changing codes, and as which source. Throws when neither may. */
  private codeEditor(encounter: EncounterDetail, user: AuthenticatedUser): "CLINICIAN" | "CODER" {
    if (this.isDoctor(user)) {
      this.assertAuthor(encounter, user);
      if (encounter.status !== EncounterStatus.OPEN) {
        throw new BadRequestException("Codes on a signed encounter are maintained by billing. Answer their query or amend the note instead.");
      }
      return "CLINICIAN";
    }
    if (!this.isCoder(user)) throw new ForbiddenException("You do not have permission to change codes.");
    if (!CODER_EDITABLE.includes(encounter.codingStatus)) {
      throw new BadRequestException(
        encounter.codingStatus === CodingStatus.CODED ? "Coding is approved. Reopen it to make changes." : "This encounter isn't ready for coding.",
      );
    }
    return "CODER";
  }

  async setDiagnoses(id: string, dto: SetDiagnosesDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    const source = this.codeEditor(encounter, user);

    const codes = dto.diagnoses.map((diagnosis) => normalizeCode(diagnosis.code));
    const duplicate = codes.find((code, index) => codes.indexOf(code) !== index);
    if (duplicate) throw new BadRequestException(`${displayCode("ICD10CM", duplicate)} is listed twice.`);
    const badFormat = codes.find((code) => !isIcd10cmFormat(code));
    if (badFormat) throw new BadRequestException(`"${badFormat}" isn't an ICD-10-CM code.`);
    if (!(await this.codeSets.isLoaded("ICD10CM"))) {
      throw new BadRequestException("The ICD-10-CM code set isn't loaded on this server. An administrator must run the code-set import.");
    }
    const known = await this.codeSets.lookup("ICD10CM", codes);
    for (const code of codes) {
      const entry = known.get(code);
      if (!entry) throw new BadRequestException(`${displayCode("ICD10CM", code)} isn't in the current ICD-10-CM code set.`);
      if (!entry.billable) {
        throw new BadRequestException(`${entry.display} is a category, not a billable code. Choose a more specific code.`);
      }
    }

    // Procedures point at diagnoses by position; carry pointers over to the new order.
    const oldCodeBySequence = new Map(encounter.diagnoses.map((diagnosis) => [diagnosis.sequence, diagnosis.code]));
    const newSequenceByCode = new Map(codes.map((code, index) => [code, index + 1]));
    const previousSource = new Map(encounter.diagnoses.map((diagnosis) => [diagnosis.code, diagnosis.source]));
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.encounterDiagnosis.deleteMany({ where: { encounterId: encounter.id, organizationId: user.organizationId } });
      await tx.encounterDiagnosis.createMany({
        data: codes.map((code, index) => ({
          organizationId: user.organizationId,
          encounterId: encounter.id,
          codeSystem: "ICD10CM",
          code,
          description: known.get(code)!.description,
          sequence: index + 1,
          source: previousSource.get(code) ?? source,
          ...(source === "CODER" ? { reviewedById: user.id, reviewedAt: now } : {}),
        })),
      });
      for (const procedure of encounter.procedures) {
        const remapped = procedure.diagnosisPointers
          .map((pointer) => newSequenceByCode.get(oldCodeBySequence.get(pointer) ?? ""))
          .filter((pointer): pointer is number => pointer !== undefined);
        if (remapped.join() !== procedure.diagnosisPointers.join()) {
          await tx.encounterProcedure.update({ where: { id: procedure.id }, data: { diagnosisPointers: remapped } });
        }
      }
      if (source === "CODER" && encounter.codingStatus === CodingStatus.READY_FOR_CODING) {
        await tx.encounter.update({ where: { id: encounter.id }, data: { codingStatus: CodingStatus.IN_REVIEW } });
      }
      await recordAudit(tx, user, "ENCOUNTER_DIAGNOSES_UPDATED", "Encounter", encounter.id, {
        details: { count: codes.length, source },
        ipAddress,
      });
    });
    return this.present(await this.load(id, user), user);
  }

  async setProcedures(id: string, dto: SetProceduresDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    const source = this.codeEditor(encounter, user);
    const diagnosisCount = encounter.diagnoses.length;

    const hcpcsCodes = dto.procedures.filter((item) => item.codeSystem === "HCPCS").map((item) => normalizeCode(item.code));
    const hcpcs = await this.codeSets.lookup("HCPCS", hcpcsCodes);
    if (hcpcsCodes.length && !(await this.codeSets.isLoaded("HCPCS"))) {
      throw new BadRequestException("The HCPCS code set isn't loaded on this server. An administrator must run the code-set import.");
    }

    const rows = dto.procedures.map((item, index) => {
      const label = `Line ${index + 1}`;
      const code = normalizeCode(item.code);
      let description = item.description?.trim() ?? "";
      if (item.codeSystem === "CPT") {
        if (!isCptFormat(code)) throw new BadRequestException(`${label}: "${item.code}" isn't a CPT code (5 digits, or 4 digits and F, T or U).`);
        if (description.length < 3) throw new BadRequestException(`${label}: enter a description for CPT ${code}.`);
      } else {
        if (!isHcpcsFormat(code)) throw new BadRequestException(`${label}: "${item.code}" isn't an HCPCS Level II code (a letter and 4 digits).`);
        const entry = hcpcs.get(code);
        if (!entry) throw new BadRequestException(`${label}: ${code} isn't in the current HCPCS code set.`);
        if (entry.terminated) throw new BadRequestException(`${label}: HCPCS ${code} has been terminated.`);
        description = entry.description.slice(0, 200);
      }

      const modifiers = [...new Set(item.modifiers.map((modifier) => modifier.trim().toUpperCase()).filter(Boolean))];
      const badModifier = modifiers.find((modifier) => !isModifierFormat(modifier));
      if (badModifier) throw new BadRequestException(`${label}: "${badModifier}" isn't a valid modifier (2 letters or digits).`);

      const pointers = [...new Set(item.diagnosisPointers)];
      const missing = pointers.find((pointer) => pointer > diagnosisCount);
      if (missing) throw new BadRequestException(`${label}: there is no diagnosis ${missing}. Add diagnoses before pointing to them.`);

      return { codeSystem: item.codeSystem, code, description, units: item.units, modifiers, diagnosisPointers: pointers };
    });

    const previousSource = new Map(encounter.procedures.map((procedure) => [`${procedure.codeSystem}:${procedure.code}`, procedure.source]));
    await this.prisma.$transaction(async (tx) => {
      await tx.encounterProcedure.deleteMany({ where: { encounterId: encounter.id, organizationId: user.organizationId } });
      if (rows.length) {
        await tx.encounterProcedure.createMany({
          data: rows.map((row) => ({
            ...row,
            organizationId: user.organizationId,
            encounterId: encounter.id,
            source: previousSource.get(`${row.codeSystem}:${row.code}`) ?? source,
          })),
        });
      }
      if (source === "CODER" && encounter.codingStatus === CodingStatus.READY_FOR_CODING) {
        await tx.encounter.update({ where: { id: encounter.id }, data: { codingStatus: CodingStatus.IN_REVIEW } });
      }
      await recordAudit(tx, user, "ENCOUNTER_PROCEDURES_UPDATED", "Encounter", encounter.id, {
        details: { count: rows.length, source },
        ipAddress,
      });
    });
    return this.present(await this.load(id, user), user);
  }

  /* ---------- Coding review ---------- */

  async startReview(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.loadForCoder(id, user);
    if (encounter.codingStatus !== CodingStatus.READY_FOR_CODING) throw new BadRequestException("Coding has already started.");
    await this.setCodingStatus(encounter.id, CodingStatus.READY_FOR_CODING, { codingStatus: CodingStatus.IN_REVIEW });
    await recordAudit(this.prisma, user, "CODING_STARTED", "Encounter", encounter.id, { ipAddress });
    return this.present(await this.load(id, user), user);
  }

  async askQuery(id: string, dto: CodingQueryDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.loadForCoder(id, user);
    if (!CODER_EDITABLE.includes(encounter.codingStatus)) throw new BadRequestException("Reopen coding before asking the clinician.");
    await this.prisma.$transaction(async (tx) => {
      const query = await tx.codingQuery.create({
        data: { organizationId: user.organizationId, encounterId: encounter.id, question: dto.question.trim(), askedById: user.id },
        select: { id: true },
      });
      await tx.encounter.update({ where: { id: encounter.id }, data: { codingStatus: CodingStatus.QUERY_OPEN } });
      await recordAudit(tx, user, "CODING_QUERY_SENT", "CodingQuery", query.id, { details: { encounterId: encounter.id }, ipAddress });
    });
    if (encounter.provider.userId) {
      await this.notifications.notifyUser(user.organizationId, encounter.provider.userId, {
        type: "CODING_QUERY",
        title: "Coding question about your note",
        body: `Billing has a question about your visit from ${this.day(encounter.serviceAt)}.`,
        link: `/dashboard/encounters/${encounter.id}`,
      });
    }
    return this.present(await this.load(id, user), user);
  }

  async answerQuery(id: string, queryId: string, dto: CodingAnswerDto, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.load(id, user);
    this.assertAuthor(encounter, user);
    const query = encounter.codingQueries.find((candidate) => candidate.id === queryId);
    if (!query) throw new NotFoundException("Question not found.");
    if (query.answeredAt) throw new BadRequestException("This question has already been answered.");

    const stillOpen = encounter.codingQueries.filter((candidate) => !candidate.answeredAt && candidate.id !== queryId).length;
    await this.prisma.$transaction(async (tx) => {
      const answered = await tx.codingQuery.updateMany({
        where: { id: query.id, answeredAt: null },
        data: { answer: dto.answer.trim(), answeredById: user.id, answeredAt: new Date() },
      });
      if (answered.count !== 1) throw new ConflictException("This question was just answered.");
      if (!stillOpen && encounter.codingStatus === CodingStatus.QUERY_OPEN) {
        await tx.encounter.update({ where: { id: encounter.id }, data: { codingStatus: CodingStatus.IN_REVIEW } });
      }
      await recordAudit(tx, user, "CODING_QUERY_ANSWERED", "CodingQuery", query.id, { details: { encounterId: encounter.id }, ipAddress });
    });
    await this.notifications.notifyUser(user.organizationId, query.askedById, {
      type: "CODING_QUERY_ANSWERED",
      title: "Clinician answered your coding question",
      body: `${encounter.provider.fullName} replied about the visit from ${this.day(encounter.serviceAt)}.`,
      link: `/dashboard/encounters/${encounter.id}`,
    });
    return this.present(await this.load(id, user), user);
  }

  async completeCoding(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.loadForCoder(id, user);
    if (encounter.codingStatus !== CodingStatus.IN_REVIEW && encounter.codingStatus !== CodingStatus.READY_FOR_CODING) {
      throw new BadRequestException(
        encounter.codingStatus === CodingStatus.QUERY_OPEN ? "Wait for the clinician to answer your question." : "Coding is already approved.",
      );
    }
    const errors = this.codingChecks(encounter).filter((check) => check.level === "error");
    if (errors.length) throw new BadRequestException(errors.map((check) => check.message).join(" "));
    await this.setCodingStatus(encounter.id, encounter.codingStatus, {
      codingStatus: CodingStatus.CODED,
      codedAt: new Date(),
      codedById: user.id,
    });
    await recordAudit(this.prisma, user, "CODING_APPROVED", "Encounter", encounter.id, {
      details: { diagnoses: encounter.diagnoses.length, procedures: encounter.procedures.length },
      ipAddress,
    });
    return this.present(await this.load(id, user), user);
  }

  async reopenCoding(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.loadForCoder(id, user);
    if (encounter.codingStatus !== CodingStatus.CODED) throw new BadRequestException("Coding isn't approved yet.");
    await this.setCodingStatus(encounter.id, CodingStatus.CODED, { codingStatus: CodingStatus.IN_REVIEW, codedAt: null, codedById: null });
    await recordAudit(this.prisma, user, "CODING_REOPENED", "Encounter", encounter.id, { ipAddress });
    return this.present(await this.load(id, user), user);
  }

  private async loadForCoder(id: string, user: AuthenticatedUser) {
    if (!this.isCoder(user)) throw new ForbiddenException("Coding review is done by billing and coding staff.");
    return this.load(id, user);
  }

  /** Status changes are conditional on the status we read, so concurrent reviewers can't overwrite each other. */
  private async setCodingStatus(id: string, expected: CodingStatus, data: Prisma.EncounterUncheckedUpdateManyInput) {
    const updated = await this.prisma.encounter.updateMany({ where: { id, codingStatus: expected }, data });
    if (updated.count !== 1) throw new ConflictException("Someone else just changed this encounter's coding. Refresh and try again.");
  }

  /* ---------- Checks ---------- */

  /** What must be true before signing (errors) and what reviewers will ask about (warnings). */
  private signChecks(encounter: EncounterDetail): EncounterCheck[] {
    const checks: EncounterCheck[] = [];
    if (!encounter.chiefComplaint?.trim()) checks.push({ level: "warning", message: "No chief complaint recorded." });
    if (!encounter.clinicalNote?.trim() && !encounter.assessment?.trim()) {
      checks.push({ level: "error", message: "Write the note or the assessment before signing." });
    }
    if (!encounter.plan?.trim()) checks.push({ level: "warning", message: "No plan recorded." });
    if (NOTE_FIELDS.some((field) => encounter[field]?.includes("***"))) {
      checks.push({ level: "error", message: "Fill in the *** blanks left by a saved phrase or template." });
    }
    if (!encounter.diagnoses.length) checks.push({ level: "error", message: "Add at least one diagnosis." });
    if (!encounter.procedures.length) {
      checks.push({ level: "warning", message: "No billable service recorded. Billing will need one to create charges." });
    }
    checks.push(...this.pointerChecks(encounter, "warning"));
    return checks;
  }

  private codingChecks(encounter: EncounterDetail): EncounterCheck[] {
    const checks: EncounterCheck[] = [];
    if (!encounter.diagnoses.length) checks.push({ level: "error", message: "No diagnoses are coded." });
    if (!encounter.procedures.length) checks.push({ level: "error", message: "No procedures or services are coded." });
    checks.push(...this.pointerChecks(encounter, "error"));
    const open = encounter.codingQueries.filter((query) => !query.answeredAt).length;
    if (open) checks.push({ level: "error", message: `${open} clinician question${open === 1 ? " is" : "s are"} still open.` });
    if (encounter.procedures.some((procedure) => !Number.isInteger(Number(procedure.units)))) checks.push({ level: "warning", message: "Some lines have fractional units. Confirm the payer accepts them." });
    return checks;
  }

  private pointerChecks(encounter: EncounterDetail, level: EncounterCheck["level"]): EncounterCheck[] {
    return encounter.procedures
      .filter((procedure) => !procedure.diagnosisPointers.length)
      .map((procedure) => ({ level, message: `${procedure.code} isn't linked to a diagnosis.` }));
  }

  /* ---------- Presentation ---------- */

  private noteChanges(encounter: EncounterDetail, dto: UpdateEncounterNoteDto): Partial<NoteFields> {
    const changes: Partial<NoteFields> = {};
    for (const field of NOTE_FIELDS) {
      if (dto[field] === undefined) continue;
      const value = dto[field]!.trim() || null;
      if (value !== encounter[field]) changes[field] = value;
    }
    return changes;
  }

  private day(date: Date) {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  private present(encounter: EncounterDetail, user: AuthenticatedUser) {
    const isAuthor = this.isDoctor(user) && encounter.provider.userId === user.id;
    const isCoder = this.isCoder(user);
    const draft = encounter.status === EncounterStatus.OPEN;
    const signed = SIGNED_STATUSES.includes(encounter.status);
    const name = (person: { firstName: string | null; lastName: string | null } | null) =>
      person ? [person.firstName, person.lastName].filter(Boolean).join(" ") : null;

    return {
      id: encounter.id,
      serviceAt: encounter.serviceAt,
      status: encounter.status,
      codingStatus: encounter.codingStatus,
      chiefComplaint: encounter.chiefComplaint,
      clinicalNote: encounter.clinicalNote,
      assessment: encounter.assessment,
      plan: encounter.plan,
      signedAt: encounter.signedAt,
      signedBy: name(encounter.signedBy),
      codedAt: encounter.codedAt,
      codedBy: name(encounter.codedBy),
      cosign: encounter.cosignerId
        ? { cosigner: name(encounter.cosigner), requestedAt: encounter.cosignRequestedAt, cosignedAt: encounter.cosignedAt }
        : null,
      createdAt: encounter.createdAt,
      updatedAt: encounter.updatedAt,
      patient: {
        id: encounter.patient.id,
        firstName: encounter.patient.firstName,
        lastName: encounter.patient.lastName,
        dateOfBirth: encounter.patient.dateOfBirth,
        sex: encounter.patient.sex,
        // Allergies are clinical; billing doesn't need them to code.
        ...(this.isDoctor(user) ? { allergies: encounter.patient.allergies } : {}),
      },
      provider: { id: encounter.provider.id, fullName: encounter.provider.fullName, specialty: encounter.provider.specialty, npi: encounter.provider.npi },
      appointment: encounter.appointment,
      diagnoses: encounter.diagnoses.map((diagnosis) => ({
        sequence: diagnosis.sequence,
        code: diagnosis.code,
        display: displayCode(diagnosis.codeSystem, diagnosis.code),
        description: diagnosis.description,
        source: diagnosis.source,
      })),
      procedures: encounter.procedures.map((procedure) => ({
        id: procedure.id,
        codeSystem: procedure.codeSystem,
        code: procedure.code,
        description: procedure.description,
        units: Number(procedure.units),
        modifiers: procedure.modifiers,
        diagnosisPointers: procedure.diagnosisPointers,
        source: procedure.source,
      })),
      amendments: encounter.amendments.map((amendment) => ({
        id: amendment.id,
        reason: amendment.reason,
        author: name(amendment.author),
        createdAt: amendment.createdAt,
        previous: amendment.previous as NoteFields,
      })),
      codingQueries: encounter.codingQueries.map((query) => ({
        id: query.id,
        question: query.question,
        askedBy: name(query.askedBy),
        createdAt: query.createdAt,
        answer: query.answer,
        answeredBy: name(query.answeredBy),
        answeredAt: query.answeredAt,
      })),
      followUps: encounter.followUps,
      checks: draft ? this.signChecks(encounter) : this.codingChecks(encounter),
      can: {
        editNote: isAuthor && draft,
        editCodes: (isAuthor && draft) || (isCoder && CODER_EDITABLE.includes(encounter.codingStatus)),
        sign: isAuthor && draft && user.permissions.includes(Permission.EncountersSign),
        amend: isAuthor && signed && user.permissions.includes(Permission.EncountersSign),
        answerQueries: isAuthor,
        startCoding: isCoder && encounter.codingStatus === CodingStatus.READY_FOR_CODING,
        askQuery: isCoder && CODER_EDITABLE.includes(encounter.codingStatus),
        completeCoding: isCoder && (encounter.codingStatus === CodingStatus.IN_REVIEW || encounter.codingStatus === CodingStatus.READY_FOR_CODING),
        reopenCoding: isCoder && encounter.codingStatus === CodingStatus.CODED,
        addFollowUp: isAuthor,
        cosign: signed && encounter.cosignerId === user.id && !encounter.cosignedAt && user.permissions.includes(Permission.EncountersSign),
      },
    };
  }
}
