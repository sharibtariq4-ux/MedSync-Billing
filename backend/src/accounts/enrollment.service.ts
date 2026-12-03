import { randomBytes, randomInt } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EnrollmentCode, OrganizationStatus, PatientStatus, Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { standInEmail } from "../auth/starter-key";
import { toDataURL } from "qrcode";
import { AppointmentService } from "../appointments/appointment.service";
import { AuthService, ClientContext } from "../auth/auth.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { hashToken } from "../auth/tokens";
import { VerificationService } from "../auth/verification.service";
import { recordAudit } from "../common/audit";
import { encryptNationalId } from "../common/national-id";
import { requirePhone } from "../common/phone";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { NotificationService } from "../notifications/notification.service";
import { PrismaService } from "../prisma/prisma.service";
import { CreateEnrollmentCodeDto, JoinHospitalDto, SignUpDto } from "./dto/accounts.dto";

type Tx = Prisma.TransactionClient;
type DoctorDetails = {
  specialty?: string;
  experienceYears?: number;
  qualification?: string;
  licenseNumber?: string;
  consultationFee?: number;
  timings?: { days: string[]; start: string; end: string };
};

const BCRYPT_ROUNDS = 12;
const QR_DAYS = 14;
/** No 0/O, 1/I/L or U, so a printed code is easy to read and type. 16 letters is about 78 bits. */
const QR_LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const QR_LENGTH = 16;

/** Accepts a typed code, or the whole link from a scanned QR code. */
export function normalizeQr(value: string): string {
  const text = value.includes("#") ? value.slice(value.lastIndexOf("#") + 1) : value;
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Sign-up with an ID an administrator created, joining another hospital, and approvals.
 *
 * An ID such as PAT-1002 is easy to guess, so it proves nothing by itself. A patient's chart
 * opens only with the private QR code made for them, a verified email that matches the
 * chart, or an administrator's approval. Staff always need approval.
 */
@Injectable()
export class EnrollmentService implements OnModuleInit {
  private readonly logger = new Logger(EnrollmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly profiles: ProfilesService,
    private readonly verification: VerificationService,
    private readonly mail: MailService,
    private readonly notifications: NotificationService,
    private readonly appointments: AppointmentService,
  ) {}

  onModuleInit() {
    this.auth.setFirstSignInHandler((input) => this.signInWithStarterKey(input));
  }

  /* ---------- Starter key ---------- */

  /**
   * An ID the hospital made (a staff ID, or a patient's chart ID) that nobody has used yet, with
   * one of that hospital's starter keys: the account opens at once, already approved, and must
   * choose its own password before anything else (AccessTokenGuard). Returns null on no match,
   * so sign-in fails with its usual message.
   */
  async signInWithStarterKey(input: { code: string; key: string; email?: string; ipAddress?: string }): Promise<User | null> {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z]{2,6}-\d{3,}$/.test(code) || input.key.length < 10) return null;
    const issued = await this.prisma.memberId.findMany({
      where: { code, status: "AVAILABLE", organization: { status: OrganizationStatus.ACTIVE } },
      select: { organizationId: true, role: true, firstName: true, lastName: true, email: true, phone: true },
    });
    const charts = await this.prisma.patient.findMany({
      where: { memberCode: code, userId: null, mergedIntoId: null, status: PatientStatus.ACTIVE, organization: { status: OrganizationStatus.ACTIVE } },
      select: { id: true, organizationId: true, firstName: true, lastName: true, email: true, phone: true },
    });
    const candidates = [
      ...issued.map((row) => ({ ...row, chartId: null as string | null })),
      ...charts.map((row) => ({ ...row, role: UserRole.PATIENT, chartId: row.id })),
    ];
    for (const candidate of candidates) {
      // Administrators also type their email, as they always do.
      if (candidate.role === UserRole.ADMIN && (!candidate.email || candidate.email.toLowerCase() !== input.email?.trim().toLowerCase())) continue;
      const keys = await this.prisma.starterKey.findMany({ where: { organizationId: candidate.organizationId, revokedAt: null }, select: { id: true, keyHash: true } });
      let used: string | null = null;
      for (const key of keys) if (await compare(input.key, key.keyHash)) used = key.id;
      if (!used) continue;

      // The ID's own email, unless another account already signs in with it.
      const own = candidate.email?.trim().toLowerCase();
      const free = own && !(await this.prisma.user.count({ where: { loginEmail: own } }));
      const now = new Date();
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            organizationId: candidate.organizationId,
            email: free ? own : standInEmail(code),
            // Nobody knows this password; the person chooses theirs next.
            passwordHash: await hash(randomBytes(32).toString("base64url"), BCRYPT_ROUNDS),
            role: candidate.role,
            status: UserStatus.PENDING_APPROVAL,
            requestedCode: code,
            firstName: candidate.firstName,
            lastName: candidate.lastName,
            phone: candidate.phone,
            // The hospital made this ID and gave out the key, which stands in for an emailed code.
            emailVerifiedAt: now,
            mustChangePassword: true,
          },
        });
        const opened = await this.open(tx, created.id, created.id);
        await tx.starterKey.update({ where: { id: used! }, data: { lastUsedAt: now } });
        await tx.auditEvent.create({
          data: { organizationId: candidate.organizationId, actorUserId: created.id, action: "STARTER_KEY_SIGN_IN", entityType: "User", entityId: created.id, details: { role: candidate.role, memberCode: code }, ipAddress: input.ipAddress },
        });
        return opened;
      });
      return user;
    }
    return null;
  }

  /* ---------- Sign-up ---------- */

  async signUp(dto: SignUpDto, client: ClientContext) {
    const phone = requirePhone(dto.phone);
    const emergencyPhone = dto.emergencyPhone ? requirePhone(dto.emergencyPhone, "emergency contact number") : null;
    if (dto.role === UserRole.PATIENT && !emergencyPhone) throw new BadRequestException("Enter an emergency contact number.");
    if (dto.role === UserRole.DOCTOR) this.checkDoctor(dto);
    const nationalIdEncrypted = encryptNationalId(dto.nationalId, this.config.get<string>("DATA_ENCRYPTION_KEY"));

    const { organizationId, qr } = await this.findHospital(dto);
    if (qr && dto.role !== UserRole.PATIENT) throw new BadRequestException("That QR code is for a patient. Enter the hospital email or code instead.");
    const code = dto.memberCode.trim().toUpperCase();
    const email = dto.email.trim().toLowerCase();
    const notReady = "That ID isn't ready for sign-up at this hospital. Check it with the hospital, or log in if you already signed up.";

    let matchesChartEmail = false;
    if (dto.role === UserRole.PATIENT) {
      const chart = await this.prisma.patient.findFirst({
        where: { organizationId, memberCode: code, userId: null, mergedIntoId: null, status: PatientStatus.ACTIVE },
        select: { id: true, email: true },
      });
      if (!chart || (qr && qr.patientId !== chart.id)) throw new BadRequestException(notReady);
      matchesChartEmail = chart.email?.trim().toLowerCase() === email;
    } else {
      const issued = await this.prisma.memberId.count({ where: { code, organizationId, role: dto.role, status: "AVAILABLE" } });
      if (!issued) throw new BadRequestException(notReady);
    }

    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);
    const now = new Date();
    let user: User;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            organizationId,
            email,
            passwordHash,
            role: dto.role,
            status: UserStatus.PENDING_APPROVAL,
            requestedCode: code,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            fatherName: dto.fatherName.trim(),
            phone,
            age: dto.age,
            ageRecordedAt: now,
            gender: dto.gender,
            address: dto.address.trim(),
            nationalIdEncrypted,
            emergencyPhone,
            shift: dto.role === UserRole.RECEPTIONIST ? dto.shift : undefined,
            enrollment: {
              ...(dto.role === UserRole.DOCTOR ? this.doctorDetails(dto) : {}),
              // Opens by itself only once this email address has been verified.
              ...(matchesChartEmail ? { matchesChartEmail: true } : {}),
            },
            passwordChangedAt: now,
          },
        });
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorUserId: created.id,
            action: "SIGN_UP_REQUESTED",
            entityType: "User",
            entityId: created.id,
            details: { role: dto.role, memberCode: code, usedQr: Boolean(qr) },
            ipAddress: client.ipAddress,
          },
        });
        if (qr) {
          await this.useQr(tx, qr);
          return this.open(tx, created.id, created.id);
        }
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An account with this email already exists. Log in instead.");
      }
      throw error;
    }

    if (this.mail.isConfigured()) {
      await this.verification.sendCode(user);
      return { next: "VERIFY_EMAIL" as const, email, memberCode: code };
    }
    if (user.status === UserStatus.ACTIVE) return { next: "LOG_IN" as const, email, memberCode: code };
    await this.announceRequest(user);
    return { next: "WAIT_FOR_APPROVAL" as const, email, memberCode: code };
  }

  /** After the emailed code is checked. Signs active people in; others wait for approval. */
  async afterEmailVerified(user: User, client: ClientContext) {
    if (user.status !== UserStatus.PENDING_APPROVAL) return this.auth.finishSignIn(user, client);
    const details = (user.enrollment ?? {}) as { matchesChartEmail?: boolean };
    if (user.role === UserRole.PATIENT && details.matchesChartEmail && user.requestedCode) {
      // Checked again now, because the chart's email may have changed since sign-up.
      const chart = await this.prisma.patient.findFirst({
        where: { organizationId: user.organizationId, memberCode: user.requestedCode, userId: null, mergedIntoId: null },
        select: { email: true },
      });
      if (chart?.email?.trim().toLowerCase() === user.email) {
        const opened = await this.prisma.$transaction((tx) => this.open(tx, user.id, user.id));
        return this.auth.finishSignIn(opened, client);
      }
    }
    await this.announceRequest(user);
    return { pendingApproval: true as const };
  }

  private checkDoctor(dto: SignUpDto) {
    const missing = [
      [dto.specialty?.trim(), "speciality"],
      [dto.experienceYears !== undefined, "experience"],
      [dto.qualification?.trim(), "qualification"],
      [dto.licenseNumber?.trim(), "PMDC or license number"],
      [dto.timings?.days.length, "available days and times"],
      [dto.consultationFee !== undefined, "consultation fee (0 if there isn't one)"],
    ].filter(([value]) => !value);
    if (missing.length) throw new BadRequestException(`Enter your ${missing.map(([, label]) => label).join(", ")}.`);
    if (dto.timings!.start >= dto.timings!.end) throw new BadRequestException("The end time must be after the start time.");
  }

  private doctorDetails(dto: SignUpDto) {
    return {
      specialty: dto.specialty!.trim(),
      experienceYears: dto.experienceYears!,
      qualification: dto.qualification!.trim(),
      licenseNumber: dto.licenseNumber!.trim(),
      consultationFee: dto.consultationFee!,
      timings: { days: [...new Set(dto.timings!.days)], start: dto.timings!.start, end: dto.timings!.end },
    };
  }

  /* ---------- Hospitals ---------- */

  /** A QR code, the hospital's code or its email: any one is enough to find the hospital. */
  private async findHospital(input: { hospitalEmail?: string; hospitalCode?: string; qrCode?: string }) {
    if (input.qrCode?.trim()) {
      const qr = await this.findQr(input.qrCode);
      return { organizationId: qr.organizationId, qr };
    }
    const joinCode = input.hospitalCode?.trim().toUpperCase();
    const hospitalEmail = input.hospitalEmail?.trim().toLowerCase();
    if (!joinCode && !hospitalEmail) throw new BadRequestException("Enter the hospital email, enter the hospital code, or scan your QR code.");
    const hospital = await this.prisma.organization.findFirst({
      where: {
        status: OrganizationStatus.ACTIVE,
        accountType: { not: "PLATFORM" },
        ...(joinCode ? { joinCode } : { hospitalEmail }),
      },
      select: { id: true },
    });
    if (!hospital) throw new BadRequestException("We couldn't find that hospital. Check the email or code with the hospital.");
    return { organizationId: hospital.id, qr: null };
  }

  /** A signed-in patient or doctor adds another hospital. */
  async join(dto: JoinHospitalDto, user: AuthenticatedUser, ipAddress?: string) {
    if (user.role !== UserRole.PATIENT && user.role !== UserRole.DOCTOR) {
      throw new ForbiddenException("Ask an administrator to change which hospitals you work in.");
    }
    const { organizationId, qr } = await this.findHospital(dto);
    if (qr && user.role !== UserRole.PATIENT) throw new BadRequestException("That QR code is for a patient.");
    const existing = await this.prisma.user.findFirst({
      where: { organizationId, OR: [{ id: user.accountId }, { primaryUserId: user.accountId }] },
    });
    if (existing?.accessOffBy) throw new ForbiddenException("Your access to this hospital is turned off. Contact the hospital.");
    if (!qr && existing?.status === UserStatus.ACTIVE) throw new ConflictException("You already belong to this hospital.");
    if (!qr && existing?.status === UserStatus.PENDING_APPROVAL) throw new ConflictException("Your request is already waiting for approval.");

    const hospital = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { id: true, name: true } });
    if (qr) {
      await this.prisma.$transaction(async (tx) => {
        const profile = await this.profiles.ensure(tx, user.accountId, organizationId, { status: UserStatus.ACTIVE });
        if (profile.status !== UserStatus.ACTIVE) throw new ForbiddenException("Your access to this hospital is off. Contact the hospital.");
        await this.useQr(tx, qr);
        await this.linkChart(tx, profile, qr.patientId);
        await recordAudit(tx, user, "HOSPITAL_JOINED_BY_QR", "Organization", organizationId, { ipAddress });
      });
      const visit = qr.appointmentId
        ? await this.prisma.appointment.findFirst({ where: { id: qr.appointmentId }, select: { code: true } })
        : null;
      return { status: "JOINED" as const, hospital, appointmentCode: visit?.code ?? null };
    }

    const profile = await this.profiles.ensure(this.prisma, user.accountId, organizationId, { status: UserStatus.PENDING_APPROVAL });
    await recordAudit(this.prisma, user, "HOSPITAL_JOIN_REQUESTED", "Organization", organizationId, { ipAddress });
    await this.announceRequest(profile);
    return { status: "WAITING" as const, hospital, appointmentCode: null };
  }

  /** The signed-in person's hospitals, including requests that are waiting. */
  async myHospitals(user: AuthenticatedUser) {
    const rows = await this.profiles.list(user.accountId);
    return rows
      .filter((row) => row.status !== UserStatus.INACTIVE || row.accessOffBy)
      .map((row) => ({
        id: row.organizationId,
        name: row.organization.name,
        accountType: row.organization.accountType,
        status: row.status,
        current: row.organizationId === user.organizationId,
      }));
  }

  /* ---------- Patient QR codes ---------- */

  async createQr(dto: CreateEnrollmentCodeDto, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: dto.patientId, organizationId: user.organizationId, mergedIntoId: null, status: PatientStatus.ACTIVE },
      select: { id: true, firstName: true, lastName: true, memberCode: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");

    let appointmentId = dto.appointmentId ?? null;
    if (appointmentId) {
      const visit = await this.prisma.appointment.count({ where: { id: appointmentId, patientId: patient.id, organizationId: user.organizationId } });
      if (!visit) throw new NotFoundException("Appointment not found.");
    } else if (dto.providerId || dto.startsAt) {
      if (!dto.providerId || !dto.startsAt) throw new BadRequestException("Choose both the doctor and the time.");
      const visit = await this.appointments.create(
        { patientId: patient.id, providerId: dto.providerId, startsAt: dto.startsAt, visitType: dto.visitType ?? "NEW_PATIENT" },
        user,
        ipAddress,
      );
      appointmentId = visit.id;
    }

    let raw = "";
    for (let i = 0; i < QR_LENGTH; i += 1) raw += QR_LETTERS[randomInt(QR_LETTERS.length)];
    const expiresAt = new Date(Date.now() + QR_DAYS * 86_400_000);
    await this.prisma.$transaction(async (tx) => {
      // A new code replaces the patient's earlier ones, so a lost printout stops working.
      await tx.enrollmentCode.updateMany({
        where: { organizationId: user.organizationId, patientId: patient.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const created = await tx.enrollmentCode.create({
        data: {
          organizationId: user.organizationId,
          patientId: patient.id,
          appointmentId,
          tokenHash: hashToken(raw),
          createdById: user.id,
          expiresAt,
        },
      });
      await recordAudit(tx, user, "PATIENT_QR_CREATED", "EnrollmentCode", created.id, { ipAddress });
    });

    const [hospital, visit] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { name: true, joinCode: true } }),
      appointmentId
        ? this.prisma.appointment.findUnique({
            where: { id: appointmentId },
            select: { code: true, startsAt: true, provider: { select: { fullName: true } } },
          })
        : null,
    ]);
    const origin = this.config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000").replace(/\/$/, "");
    const code = raw.match(/.{4}/g)!.join("-");
    // Browsers never send the part after # to a server, so the code stays out of server logs.
    const link = `${origin}/join#${code}`;
    return {
      code,
      link,
      qrDataUrl: await toDataURL(link, { margin: 2, width: 480 }),
      expiresAt,
      hospital,
      patient: { name: `${patient.firstName} ${patient.lastName}`, memberCode: patient.memberCode },
      appointment: visit ? { code: visit.code, startsAt: visit.startsAt, doctor: visit.provider.fullName } : null,
    };
  }

  /** What someone holding a QR code sees before signing up: no name, contact or health details. */
  async previewQr(value: string) {
    const qr = await this.findQr(value);
    const [hospital, patient] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: qr.organizationId }, select: { name: true } }),
      this.prisma.patient.findUniqueOrThrow({ where: { id: qr.patientId }, select: { memberCode: true, userId: true } }),
    ]);
    return { hospital: hospital.name, memberCode: patient.memberCode, hasAccount: Boolean(patient.userId) };
  }

  private async findQr(value: string): Promise<EnrollmentCode> {
    const raw = normalizeQr(value);
    const qr = raw.length === QR_LENGTH ? await this.prisma.enrollmentCode.findUnique({ where: { tokenHash: hashToken(raw) } }) : null;
    const open = qr
      ? await this.prisma.organization.count({ where: { id: qr.organizationId, status: OrganizationStatus.ACTIVE } })
      : 0;
    if (!qr || !open || qr.usedAt || qr.revokedAt || qr.expiresAt <= new Date()) {
      throw new BadRequestException("This QR code isn't valid, was already used or has expired. Ask the receptionist for a new one.");
    }
    return qr;
  }

  private async useQr(tx: Tx, qr: EnrollmentCode) {
    const used = await tx.enrollmentCode.updateMany({
      where: { id: qr.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new ConflictException("This QR code was just used. Ask the receptionist for a new one.");
  }

  /* ---------- Approving ---------- */

  async approve(userId: string, actor: AuthenticatedUser, ipAddress?: string) {
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.status !== UserStatus.PENDING_APPROVAL) throw new BadRequestException("This request was already answered.");
    if (target.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(actor);
    if (target.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can approve administrators.");
    if (!target.emailVerifiedAt && !target.primaryUserId && this.mail.isConfigured()) {
      throw new BadRequestException("This person hasn't verified their email yet. They can do that by logging in.");
    }
    const opened = await this.prisma.$transaction(
      async (tx) => {
        const result = await this.open(tx, userId, actor.id);
        await tx.auditEvent.create({
          data: {
            organizationId: target.organizationId,
            actorUserId: await this.profiles.actorIn(tx, actor, target.organizationId),
            action: "SIGN_UP_APPROVED",
            entityType: "User",
            entityId: userId,
            details: { role: target.role, memberCode: result.memberCode },
            ipAddress,
          },
        });
        await this.profiles.syncAgency(tx, target.organizationId);
        return result;
      },
      { timeout: 20_000 },
    );
    await this.tellPerson(opened, "Your access was approved", "You can now use MedSync at this hospital.");
    return { status: opened.status, memberCode: opened.memberCode };
  }

  async reject(userId: string, actor: AuthenticatedUser, ipAddress?: string) {
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.status !== UserStatus.PENDING_APPROVAL) throw new BadRequestException("This request was already answered.");
    if (target.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(actor);
    if (target.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can reject administrators.");
    // Sent first, because a rejected sign-up gives up its email so the person can try again.
    await this.tellPerson(target, "Your request wasn't approved", "Contact the hospital if you have questions.");
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: userId, status: UserStatus.PENDING_APPROVAL },
        data: {
          status: UserStatus.INACTIVE,
          rejectedAt: new Date(),
          ...(target.primaryUserId ? {} : { email: `rejected-${target.id}@medsync.invalid` }),
        },
      });
      if (changed.count !== 1) throw new ConflictException("This request was just answered by someone else.");
      await tx.auditEvent.create({
        data: {
          organizationId: target.organizationId,
          actorUserId: await this.profiles.actorIn(tx, actor, target.organizationId),
          action: "SIGN_UP_REJECTED",
          entityType: "User",
          entityId: userId,
          details: { role: target.role },
          ipAddress,
        },
      });
    });
    return { status: UserStatus.INACTIVE };
  }

  /** Turns a waiting profile on and connects it to its ID, chart or doctor record. */
  private async open(tx: Tx, userId: string, actorId: string): Promise<User> {
    const waiting = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const code = waiting.requestedCode;
    if (waiting.role !== UserRole.PATIENT && code) {
      const claimed = await tx.memberId.updateMany({
        where: { code, organizationId: waiting.organizationId, role: waiting.role, status: "AVAILABLE" },
        data: { status: "CLAIMED", claimedById: userId },
      });
      if (claimed.count !== 1) throw new ConflictException(`${code} was already used or deleted. Reject this request and create a new ID.`);
    }
    const changed = await tx.user.updateMany({
      where: { id: userId, status: UserStatus.PENDING_APPROVAL },
      data: {
        status: UserStatus.ACTIVE,
        requestedCode: null,
        rejectedAt: null,
        accessOffBy: null,
        ...(waiting.role !== UserRole.PATIENT && code ? { memberCode: code } : {}),
      },
    });
    if (changed.count !== 1) throw new ConflictException("This request was just answered by someone else.");
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });

    if (user.role === UserRole.PATIENT) {
      const linked = await tx.patient.count({ where: { userId: user.id } });
      if (code) {
        const chart = await tx.patient.findFirst({
          where: { organizationId: user.organizationId, memberCode: code, userId: null, mergedIntoId: null },
          select: { id: true },
        });
        if (!chart) throw new ConflictException(`${code} is already linked to an account. Reject this request.`);
        await this.linkChart(tx, user, chart.id);
      } else if (!linked) {
        await tx.patient.create({
          data: {
            organizationId: user.organizationId,
            userId: user.id,
            firstName: user.firstName ?? "",
            lastName: user.lastName ?? "",
            email: user.email,
            ...this.chartDetails(user),
          },
        });
      }
    }
    if (user.role === UserRole.DOCTOR) await this.linkProvider(tx, user);
    this.logger.log(`Profile ${user.id} opened by ${actorId}`);
    return tx.user.findUniqueOrThrow({ where: { id: userId } });
  }

  private chartDetails(user: User) {
    return {
      fatherName: user.fatherName,
      age: user.age,
      ageRecordedAt: user.ageRecordedAt,
      sex: user.gender,
      phone: user.phone,
      address: user.address,
      nationalIdEncrypted: user.nationalIdEncrypted,
      emergencyContactPhone: user.emergencyPhone,
    };
  }

  /** Links a chart to its patient and fills in blanks. What staff already recorded isn't changed. */
  private async linkChart(tx: Tx, user: User, patientId: string) {
    const chart = await tx.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId, mergedIntoId: null } });
    if (!chart) throw new NotFoundException("The patient record wasn't found.");
    if (chart.userId === user.id) return;
    if (chart.userId) throw new ConflictException("This patient record already belongs to another account.");
    const other = await tx.patient.count({ where: { userId: user.id } });
    if (other) throw new ConflictException("You already have a patient record at this hospital. Ask the receptionist to merge the two records.");
    const details: Record<string, unknown> = { ...this.chartDetails(user), email: user.email };
    const blanks = Object.fromEntries(
      Object.entries(details).filter(([key, value]) => value != null && chart[key as keyof typeof chart] == null),
    );
    const linked = await tx.patient.updateMany({ where: { id: chart.id, userId: null }, data: { ...blanks, userId: user.id } });
    if (linked.count !== 1) throw new ConflictException("This patient record was just linked to another account.");
  }

  /** The doctor's record in this hospital. Their fee and hours can be different in each one. */
  private async linkProvider(tx: Tx, user: User) {
    if (await tx.provider.count({ where: { userId: user.id } })) return;
    const details = (user.enrollment ?? {}) as DoctorDetails;
    // A doctor who signed up before these details were asked for: use their record from another hospital.
    const accountId = user.primaryUserId ?? user.id;
    const known = await tx.provider.findFirst({
      where: { user: { OR: [{ id: accountId }, { primaryUserId: accountId }] } },
      orderBy: { createdAt: "asc" },
    });
    const timings = details.timings;
    const weeklySchedule = timings
      ? Object.fromEntries(timings.days.map((day) => [day, [{ start: timings.start, end: timings.end }]]))
      : ((known?.weeklySchedule ?? {}) as Prisma.InputJsonObject);
    const data = {
      userId: user.id,
      specialty: details.specialty ?? known?.specialty ?? "General Physician",
      qualifications: details.qualification ?? known?.qualifications,
      licenseNumber: details.licenseNumber ?? known?.licenseNumber,
      experienceYears: details.experienceYears ?? known?.experienceYears,
      consultationFee: details.consultationFee ?? known?.consultationFee,
      phone: user.phone,
      departmentId: user.departmentId,
    };
    // A record the hospital already made for this doctor, matched by email, keeps its name, hours and bookings.
    const prepared = await tx.provider.findMany({
      where: { organizationId: user.organizationId, userId: null, email: { equals: user.email, mode: "insensitive" } },
      select: { id: true, weeklySchedule: true },
      take: 2,
    });
    if (prepared.length === 1) {
      const hasHours = Object.keys((prepared[0].weeklySchedule ?? {}) as object).length > 0;
      await tx.provider.update({ where: { id: prepared[0].id }, data: { ...data, ...(hasHours ? {} : { weeklySchedule }) } });
      return;
    }
    const name = [user.firstName, user.lastName].filter(Boolean).join(" ").replace(/^dr\.?\s+/i, "");
    await tx.provider.create({
      data: { ...data, organizationId: user.organizationId, fullName: `Dr. ${name}`, email: user.email, weeklySchedule },
    });
  }

  /* ---------- Telling people ---------- */

  /** Tells the people who can approve a request. Doctor requests are also emailed to the Super Admin. */
  private async announceRequest(user: User) {
    const role = user.role.replaceAll("_", " ").toLowerCase();
    const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
    await this.notifications.notifyRoles(user.organizationId, [UserRole.ADMIN], {
      type: "STAFF_ACCESS_REQUESTED",
      title: user.role === UserRole.PATIENT ? "New patient request" : "New enrollment request",
      body: `${name} (${user.requestedCode ?? user.memberCode ?? "no ID yet"}) asked to join as a ${role}.`,
      link: "/dashboard/admin/panel",
    });
    if (user.role !== UserRole.DOCTOR) return;
    const hospital = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true } });
    const admins = await this.prisma.user.findMany({
      where: { isSuperAdmin: true, primaryUserId: null, status: UserStatus.ACTIVE },
      select: { id: true, organizationId: true, email: true },
    });
    const text = `${name} (${user.requestedCode ?? user.memberCode}) asked to join ${hospital?.name ?? "a hospital"} as a doctor. Open the Admin Panel in MedSync to approve or reject the request.`;
    for (const admin of admins) {
      await this.notifications.notifyUser(admin.organizationId, admin.id, {
        type: "STAFF_ACCESS_REQUESTED",
        title: "Doctor enrollment request",
        body: text,
        link: "/dashboard/admin/panel",
      });
      const message = { to: admin.email, subject: "New doctor enrollment request", text, html: emailLayout("Doctor enrollment request", `<p style="margin:0;line-height:1.6">${escapeHtml(text)}</p>`) };
      // There's no patient information here, so it can also use the mailbox for website questions.
      try {
        if (this.mail.isConfigured()) await this.mail.send(message);
        else if (this.mail.canSendContact()) await this.mail.sendContact(message);
      } catch (error) {
        this.logger.warn(`Doctor request email failed: ${String(error)}`);
      }
    }
  }

  /** In the app, and by email when it's set up, because someone whose access is off can't open the app. */
  async tellPerson(user: Pick<User, "id" | "organizationId" | "email">, title: string, detail: string) {
    const hospital = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true } });
    const body = `${hospital?.name ?? "Your hospital"}: ${detail}`;
    await this.notifications.notifyUser(user.organizationId, user.id, { type: "ACCESS_CHANGED", title, body });
    if (!this.mail.isConfigured()) return;
    try {
      await this.mail.send({ to: user.email, subject: title, text: body, html: emailLayout(title, `<p style="margin:0;line-height:1.6">${escapeHtml(body)}</p>`) });
    } catch (error) {
      this.logger.warn(`Access email failed: ${String(error)}`);
    }
  }
}
