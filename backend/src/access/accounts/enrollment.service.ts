// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: Sign-up with an ID an administrator created, joining another hospital, and approvals.
import { randomBytes, randomInt } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EnrollmentCode, OrganizationStatus, PatientStatus, Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { standInEmail } from "../auth/starter-key";
import { toDataURL } from "qrcode";
import { AppointmentService } from "../../front-desk/appointments/appointment.service";
import { AuthService, ClientContext } from "../auth/auth.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { hashToken } from "../auth/tokens";
import { VerificationService } from "../auth/verification.service";
import { recordAudit } from "../../platform/common/audit";
import { encryptNationalId } from "../../platform/common/national-id";
import { requirePhone } from "../../platform/common/phone";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { SmsService } from "../../platform/sms/sms.service";
import { CreateEnrollmentCodeDto, JoinHospitalDto, ResubmitDto, SignUpDto } from "./dto/accounts.dto";
import { entitlementsOf } from "../../platform/common/entitlements";
import { onlyThisComputer, publicAppUrl } from "../../platform/common/public-url";

type Tx = Prisma.TransactionClient;
type DoctorInput = Pick<SignUpDto, "specialty" | "experienceYears" | "qualification" | "licenseNumber" | "consultationFee" | "timings">;
type DoctorDetails = {
  specialty?: string;
  experienceYears?: number;
  qualification?: string;
  licenseNumber?: string;
  consultationFee?: number;
  timings?: { days: string[]; start: string; end: string };
};

const BCRYPT_ROUNDS = 12;
const QR_DAYS = 7;
/** No 0/O, 1/I/L or U, so a printed code is easy to read and type. 16 letters is about 78 bits. */
const QR_LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
/** In the QR code's link. */
const QR_LENGTH = 16;
/**
 * Printed under the QR code for typing in: about 39 bits. Enough because each one works once, for
 * 7 days, for one chart, and checking codes is rate limited.
 */
const SHORT_LENGTH = 8;
const ROLE_NAMES: Record<UserRole, string> = {
  ADMIN: "Admin", DOCTOR: "Doctor", RECEPTIONIST: "Receptionist", BILLING_SPECIALIST: "Biller", PATIENT: "Patient",
};

/** Why a staff ID can't be used for this sign-up, or null when it can. */
export function idProblem(
  row: { organizationId: string; role: UserRole; status: string; expiresAt: Date | null } | null,
  want: { organizationId: string; role: UserRole },
  now = new Date(),
): string | null {
  if (!row) return "We couldn't find that ID. Check it with the hospital.";
  if (row.organizationId !== want.organizationId) return "That ID belongs to a different hospital. Check the hospital email or code.";
  if (row.role !== want.role) return `That is a ${ROLE_NAMES[row.role]} ID. Use the ${ROLE_NAMES[row.role]} sign-up form.`;
  if (row.status === "CLAIMED") return "That ID was already used for a sign-up. Log in instead, or ask the hospital for a new ID.";
  if (row.status !== "AVAILABLE") return "That ID was cancelled by the hospital. Ask them for a new one.";
  if (row.expiresAt && row.expiresAt <= now) return "That ID has expired. Ask the hospital for a new one.";
  return null;
}

/** What doesn't match the name and phone the administrator expected, if they entered any. */
export function expectedMismatch(
  expected: { firstName: string | null; lastName: string | null; phone: string | null },
  given: { firstName: string; lastName: string; phone: string },
): string[] {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const digits = (value: string) => value.replace(/\D/g, "").slice(-10);
  return [
    expected.firstName && !same(expected.firstName, given.firstName) ? "first name" : null,
    expected.lastName && !same(expected.lastName, given.lastName) ? "last name" : null,
    expected.phone && digits(expected.phone) !== digits(given.phone) ? "phone" : null,
  ].filter((item): item is string => Boolean(item));
}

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
    @Optional() private readonly sms?: SmsService,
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
      where: { code, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }], organization: { status: OrganizationStatus.ACTIVE } },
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
    if (dto.confirmPassword !== undefined && dto.confirmPassword !== dto.password) throw new BadRequestException("Passwords do not match.");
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
    let mismatch: string[] = [];
    if (dto.role === UserRole.PATIENT) {
      if (!code.startsWith("PAT-")) throw new BadRequestException("That isn't a Patient ID. Use the sign-up form for your role.");
      const chart = await this.prisma.patient.findFirst({
        where: { memberCode: code, mergedIntoId: null, status: PatientStatus.ACTIVE },
        select: { id: true, email: true, organizationId: true, userId: true },
      });
      if (!chart) throw new BadRequestException("We couldn't find that Patient ID. Check it with the hospital.");
      if (chart.organizationId !== organizationId) throw new BadRequestException("That Patient ID belongs to a different hospital. Check the hospital email or code.");
      if (chart.userId || (qr && qr.patientId !== chart.id)) throw new BadRequestException(notReady);
      // A QR code proves the patient, so a waiting guess never blocks them.
      const waiting = qr ? 0 : await this.prisma.user.count({ where: { organizationId, requestedCode: code, status: UserStatus.PENDING_APPROVAL, deletedAt: null } });
      if (waiting) throw new BadRequestException("Someone already signed up with this Patient ID and is waiting for approval. Ask the hospital.");
      matchesChartEmail = chart.email?.trim().toLowerCase() === email;
    } else {
      const issued = await this.prisma.memberId.findUnique({ where: { code } });
      const problem = idProblem(issued, { organizationId, role: dto.role });
      if (problem || !issued) throw new BadRequestException(problem);
      mismatch = expectedMismatch(issued, { firstName: dto.firstName, lastName: dto.lastName, phone });
    }
    // A rejected sign-up gives its email back, so the person can try again with a new ID.
    await this.prisma.user.updateMany({
      where: { loginEmail: email, rejectedAt: { not: null }, status: UserStatus.INACTIVE, primaryUserId: null, hospitalProfiles: { none: {} } },
      data: { email: `rejected-${randomBytes(6).toString("hex")}@medsync.invalid` },
    });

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
              ...(mismatch.length ? { idMismatch: mismatch } : {}),
            },
            passwordChangedAt: now,
            termsAcceptedAt: now,
          },
        });
        if (dto.role !== UserRole.PATIENT) {
          // One ID, one sign-up: it's used now, even while the sign-up waits for approval.
          const claimed = await tx.memberId.updateMany({
            where: { code, organizationId, role: dto.role, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
            data: { status: "CLAIMED", claimedById: created.id, claimedAt: now },
          });
          if (claimed.count !== 1) throw new ConflictException("That ID was just used for another sign-up. Ask the hospital for a new one.");
        }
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

  private checkDoctor(dto: DoctorInput) {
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

  private doctorDetails(dto: DoctorInput) {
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
    if (!user.isSuperAdmin) {
      const plan = await entitlementsOf(this.prisma, user.organizationId);
      if (plan && !plan.features.includes("QR_CODES")) {
        throw new ForbiddenException({ code: "FEATURE_LOCKED", message: `Patient QR codes aren't in your plan (${plan.planName}). Upgrade your plan to use them.`, feature: "QR_CODES" });
      }
    }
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

    const letters = (length: number) => Array.from({ length }, () => QR_LETTERS[randomInt(QR_LETTERS.length)]).join("");
    const raw = letters(QR_LENGTH);
    const short = letters(SHORT_LENGTH);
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
          shortCodeHash: hashToken(short),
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
    // The address a phone opens. FRONTEND_ORIGIN is often localhost, which a phone can't reach.
    const origin = publicAppUrl(this.config);
    // Browsers never send the part after # to a server, so the code stays out of server logs.
    const link = `${origin}/join#${raw.match(/.{4}/g)!.join("-")}`;
    return {
      /** False when the link only opens on this computer (no PUBLIC_APP_URL set). */
      phoneReady: !onlyThisComputer(link),
      /** Printed under the QR code, for "Or type the code under the QR". */
      code: short.match(/.{4}/g)!.join("-"),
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
    // The long code is in the QR's link; the short one is printed under it. Codes made before Stage 13 are long only.
    const qr = raw.length === QR_LENGTH
      ? await this.prisma.enrollmentCode.findUnique({ where: { tokenHash: hashToken(raw) } })
      : raw.length === SHORT_LENGTH ? await this.prisma.enrollmentCode.findUnique({ where: { shortCodeHash: hashToken(raw) } }) : null;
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
    if (target.status !== UserStatus.PENDING_APPROVAL || target.deletedAt) throw new BadRequestException("This request was already answered.");
    if (target.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(actor);
    if (target.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can approve administrators.");
    if (!target.emailVerifiedAt && !target.primaryUserId && this.mail.isConfigured()) {
      throw new BadRequestException({ code: "EMAIL_NOT_VERIFIED", message: "This person hasn't verified their email yet. Open View details to send them a new code, or confirm their email if you've checked it's theirs." });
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

  /**
   * The reason is shown to the person when they sign in. Their email stays until they sign up
   * again with a new ID. The ID they used stays used: one ID, one sign-up.
   */
  async reject(userId: string, actor: AuthenticatedUser, ipAddress?: string, reason = "") {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException("Write the reason. The person will see it.");
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.status !== UserStatus.PENDING_APPROVAL) throw new BadRequestException("This request was already answered.");
    if (target.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(actor);
    if (target.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can reject administrators.");
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: userId, status: UserStatus.PENDING_APPROVAL },
        data: { status: UserStatus.INACTIVE, rejectedAt: new Date(), rejectionReason: why, changesNote: null, changesRequestedAt: null },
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
    await this.tellPerson(target, "Your sign-up wasn't approved", `Reason: ${why}`);
    return { status: UserStatus.INACTIVE };
  }

  /** The person keeps waiting, edits their details and sends them again (resubmit). */
  async requestChanges(userId: string, actor: AuthenticatedUser, note: string, ipAddress?: string) {
    const text = note.trim();
    if (text.length < 3) throw new BadRequestException("Write what should be changed. The person will see it.");
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.status !== UserStatus.PENDING_APPROVAL || target.deletedAt) throw new BadRequestException("This request was already answered.");
    if (target.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(actor);
    if (target.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can answer administrators.");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { changesNote: text, changesRequestedAt: new Date() } });
      await tx.auditEvent.create({
        data: {
          organizationId: target.organizationId,
          actorUserId: await this.profiles.actorIn(tx, actor, target.organizationId),
          action: "SIGN_UP_CHANGES_REQUESTED",
          entityType: "User",
          entityId: userId,
          details: { role: target.role },
          ipAddress,
        },
      });
    });
    await this.tellPerson(target, "Please update your sign-up", `${text} Log in to edit your details and send them again.`);
    return { changesRequested: true };
  }

  /** What a person asked to change sees in their form. The CNIC is never sent back. */
  async resubmitDetails(userId: string) {
    const user = await this.waitingForChanges(userId);
    const details = (user.enrollment ?? {}) as DoctorDetails;
    return {
      role: user.role,
      memberCode: user.requestedCode,
      note: user.changesNote,
      firstName: user.firstName, lastName: user.lastName, fatherName: user.fatherName, phone: user.phone, age: user.age,
      gender: user.gender, address: user.address, emergencyPhone: user.emergencyPhone, email: user.email, shift: user.shift,
      hasNationalId: Boolean(user.nationalIdEncrypted),
      specialty: details.specialty ?? null, experienceYears: details.experienceYears ?? null, qualification: details.qualification ?? null,
      licenseNumber: details.licenseNumber ?? null, consultationFee: details.consultationFee ?? null, timings: details.timings ?? null,
    };
  }

  /** Saves the edited details and puts the request back in the approval queue. */
  async resubmit(userId: string, dto: ResubmitDto, ipAddress?: string) {
    const user = await this.waitingForChanges(userId);
    const phone = requirePhone(dto.phone);
    const emergencyPhone = dto.emergencyPhone ? requirePhone(dto.emergencyPhone, "emergency contact number") : null;
    if (user.role === UserRole.PATIENT && !emergencyPhone) throw new BadRequestException("Enter an emergency contact number.");
    if (user.role === UserRole.RECEPTIONIST && !dto.shift) throw new BadRequestException("Choose your shift.");
    const doctor = user.role === UserRole.DOCTOR ? (this.checkDoctor(dto), this.doctorDetails(dto)) : {};
    const nationalIdEncrypted = dto.nationalId?.trim()
      ? encryptNationalId(dto.nationalId, this.config.get<string>("DATA_ENCRYPTION_KEY"))
      : undefined;
    const issued = user.requestedCode && user.role !== UserRole.PATIENT ? await this.prisma.memberId.findUnique({ where: { code: user.requestedCode } }) : null;
    const mismatch = issued ? expectedMismatch(issued, { firstName: dto.firstName, lastName: dto.lastName, phone }) : [];
    const kept = (user.enrollment ?? {}) as Record<string, unknown>;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          firstName: dto.firstName.trim(), lastName: dto.lastName.trim(), fatherName: dto.fatherName.trim(), phone,
          age: dto.age, ageRecordedAt: new Date(), gender: dto.gender, address: dto.address.trim(), emergencyPhone,
          ...(nationalIdEncrypted ? { nationalIdEncrypted } : {}),
          shift: user.role === UserRole.RECEPTIONIST ? dto.shift : undefined,
          enrollment: {
            ...(kept.matchesChartEmail ? { matchesChartEmail: true } : {}),
            ...doctor,
            ...(mismatch.length ? { idMismatch: mismatch } : {}),
            resubmittedAt: new Date().toISOString(),
          },
          changesNote: null,
          changesRequestedAt: null,
        },
      });
      await tx.auditEvent.create({
        data: { organizationId: user.organizationId, actorUserId: user.id, action: "SIGN_UP_RESUBMITTED", entityType: "User", entityId: user.id, ipAddress },
      });
    });
    await this.announceRequest(await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } }));
    return { resubmitted: true };
  }

  private async waitingForChanges(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.PENDING_APPROVAL || !user.changesNote || user.deletedAt) {
      throw new BadRequestException("There's nothing to change. Log in again to see your request's status.");
    }
    return user;
  }

  /** Turns a waiting profile on and connects it to its ID, chart or doctor record. */
  private async open(tx: Tx, userId: string, actorId: string): Promise<User> {
    const waiting = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const code = waiting.requestedCode;
    if (waiting.role !== UserRole.PATIENT && code) {
      // Sign-up already marked the ID used by this person. A starter-key sign-in uses it here.
      const claimed = await tx.memberId.updateMany({
        where: {
          code, organizationId: waiting.organizationId, role: waiting.role,
          OR: [{ status: "CLAIMED", claimedById: userId }, { status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
        },
        data: { status: "CLAIMED", claimedById: userId, claimedAt: new Date() },
      });
      if (claimed.count !== 1) throw new ConflictException(`${code} was revoked, has expired or belongs to someone else. Reject this request and create a new ID.`);
    }
    const changed = await tx.user.updateMany({
      where: { id: userId, status: UserStatus.PENDING_APPROVAL },
      data: {
        status: UserStatus.ACTIVE,
        requestedCode: null,
        rejectedAt: null,
        rejectionReason: null,
        changesNote: null,
        changesRequestedAt: null,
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
    // A chart made with only an ID has empty names; the patient's own ones fill them.
    if (!chart.firstName.trim()) details.firstName = user.firstName ?? "";
    if (!chart.lastName.trim()) details.lastName = user.lastName ?? "";
    const blank = (key: string) => {
      const value = chart[key as keyof typeof chart];
      return value == null || ((key === "firstName" || key === "lastName") && String(value).trim() === "");
    };
    const blanks = Object.fromEntries(Object.entries(details).filter(([key, value]) => value != null && blank(key)));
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
      link: "/dashboard/admin/panel?tab=approvals",
    });
    // Receptionists approve patients too.
    if (user.role === UserRole.PATIENT) {
      await this.notifications.notifyRoles(user.organizationId, [UserRole.RECEPTIONIST], {
        type: "STAFF_ACCESS_REQUESTED",
        title: "New patient request",
        body: `${name} (${user.requestedCode ?? "no ID yet"}) asked to join as a patient.`,
        link: "/dashboard/patient-requests",
      });
    }
    await this.emailAdmins(user, name, role);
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

  /** Only when the hospital turned it on (Organization settings). No health details are sent. */
  private async emailAdmins(user: User, name: string, role: string) {
    const hospital = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true, emailNewSignUps: true } });
    if (!hospital?.emailNewSignUps || !this.mail.isConfigured()) return;
    const admins = await this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: UserRole.ADMIN, status: UserStatus.ACTIVE, deletedAt: null },
      select: { email: true },
    });
    const text = `${name} (${user.requestedCode ?? "no ID"}) signed up at ${hospital.name} as a ${role} and is waiting for approval. Open Pending approvals in MedSync to answer.`;
    for (const admin of admins) {
      try {
        await this.mail.send({ to: admin.email, subject: "New sign-up waiting for approval", text, html: emailLayout("New sign-up waiting", `<p style="margin:0;line-height:1.6">${escapeHtml(text)}</p>`) });
      } catch (error) {
        this.logger.warn(`Sign-up email to an administrator failed: ${String(error)}`);
      }
    }
  }

  /**
   * In the app, by email when it's set up, and by text when the hospital has Twilio, because
   * someone whose access is off can't open the app.
   */
  async tellPerson(user: Pick<User, "id" | "organizationId" | "email"> & { phone?: string | null }, title: string, detail: string) {
    const hospital = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true } });
    const body = `${hospital?.name ?? "Your hospital"}: ${detail}`;
    await this.notifications.notifyUser(user.organizationId, user.id, { type: "ACCESS_CHANGED", title, body });
    if (this.mail.isConfigured() && !user.email.endsWith(".invalid")) {
      try {
        await this.mail.send({ to: user.email, subject: title, text: body, html: emailLayout(title, `<p style="margin:0;line-height:1.6">${escapeHtml(body)}</p>`) });
      } catch (error) {
        this.logger.warn(`Access email failed: ${String(error)}`);
      }
    }
    if (user.phone && this.sms && (await this.sms.isConfigured(user.organizationId))) {
      try {
        await this.sms.send(user.organizationId, user.phone, `MedSync - ${title}. ${body}`);
      } catch (error) {
        this.logger.warn(`Access text failed: ${String(error)}`);
      }
    }
  }
}
