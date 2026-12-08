// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: The approval queue, sign-up details, and helping people sign in.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { Permission } from "../auth/permissions";
import { ProfilesService } from "../auth/profiles.service";
import { RESEND_COOLDOWN_SECONDS, VerificationService } from "../auth/verification.service";
import { maskCnic, revealNationalId } from "../../platform/common/national-id";
import { requirePhone } from "../../platform/common/phone";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { SmsService } from "../../platform/sms/sms.service";
import { ApprovalsQueryDto, IdsQueryDto, NewPatientIdDto } from "./dto/accounts.dto";
import { EnrollmentService } from "./enrollment.service";

type Tx = Prisma.TransactionClient;
type DoctorDetails = { specialty?: string; experienceYears?: number; qualification?: string; licenseNumber?: string; consultationFee?: number; timings?: { days: string[]; start: string; end: string } };

/** Receptionists work only with patients in their own hospital. */
export type Reach = "PATIENTS" | "EVERYONE";

const nameOf = (person: { firstName: string | null; lastName: string | null }) => [person.firstName, person.lastName].filter(Boolean).join(" ");
const STAFF = [UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST, UserRole.PATIENT] as const;

/**
 * The approval queue, sign-up details, and helping people sign in. Administrators reach everyone
 * in their hospital (the Super Admin: every hospital). Receptionists reach only patients in their
 * own hospital, see the CNIC masked, and can't reveal it. Nobody ever sees or sets a password.
 */
@Injectable()
export class AccessHelpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
    private readonly enrollment: EnrollmentService,
    private readonly verification: VerificationService,
    private readonly mail: MailService,
    @Optional() private readonly sms?: SmsService,
  ) {}

  static reachOf(user: AuthenticatedUser): Reach {
    return user.permissions.includes(Permission.UsersManage) ? "EVERYONE" : "PATIENTS";
  }

  private scope(user: AuthenticatedUser, reach: Reach, requested?: string): Prisma.UserWhereInput {
    if (reach === "PATIENTS") return { organizationId: user.organizationId, role: UserRole.PATIENT };
    if (user.isSuperAdmin) return requested ? { organizationId: requested } : {};
    if (requested && requested !== user.organizationId) throw new NotFoundException("That hospital wasn't found.");
    return { organizationId: user.organizationId };
  }

  /**
   * The login linked to a patient chart in this hospital, for the sign-in help on the chart page.
   * Patient records don't carry account IDs, so the front desk asks here.
   */
  async accountOfChart(patientId: string, user: AuthenticatedUser) {
    const chart = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: { user: { select: { id: true, deletedAt: true, role: true } } },
    });
    if (!chart) throw new NotFoundException("That patient wasn't found.");
    const account = chart.user && !chart.user.deletedAt && chart.user.role === UserRole.PATIENT ? chart.user : null;
    return { userId: account?.id ?? null };
  }

  /** The person an action is for, after checking the signed-in user may act on them. */
  private async target(id: string, user: AuthenticatedUser, reach: Reach) {
    const person = await this.prisma.user.findFirst({
      where: { id, deletedAt: null, ...this.scope(user, reach) },
      include: { primaryUser: { select: { isSuperAdmin: true } } },
    });
    if (!person) throw new NotFoundException("That person wasn't found.");
    if (person.id === user.id) throw new BadRequestException("Use your own Settings for your account.");
    if (person.isSuperAdmin || person.primaryUser?.isSuperAdmin) throw new ForbiddenException("The Super Admin's account can't be changed here.");
    if (person.role === UserRole.ADMIN && !user.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can change an administrator.");
    return person;
  }

  private async audit(client: Tx | PrismaService, user: AuthenticatedUser, organizationId: string, action: string, entityId: string, details: Prisma.InputJsonObject, ipAddress?: string) {
    await client.auditEvent.create({
      data: {
        organizationId,
        actorUserId: await this.profiles.actorIn(client, user, organizationId),
        action,
        entityType: "User",
        entityId,
        details: { ...details, ...(user.isSuperAdmin ? { bySuperAdmin: true } : {}) },
        ipAddress,
      },
    });
  }

  /* ---------- Admin home ---------- */

  async summary(user: AuthenticatedUser, organizationId?: string) {
    const scope = this.scope(user, "EVERYONE", organizationId);
    const notSuperAdmin: Prisma.UserWhereInput = { isSuperAdmin: false, OR: [{ primaryUserId: null }, { primaryUser: { isSuperAdmin: false } }] };
    const [pending, active, unusedIds, recent] = await Promise.all([
      this.prisma.user.groupBy({ by: ["role"], where: { ...scope, status: UserStatus.PENDING_APPROVAL, deletedAt: null }, _count: true }),
      this.prisma.user.groupBy({ by: ["role"], where: { ...scope, ...notSuperAdmin, status: UserStatus.ACTIVE, deletedAt: null }, _count: true }),
      this.prisma.memberId.count({
        where: { organizationId: scope.organizationId as string | undefined, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      }),
      this.prisma.user.findMany({
        where: { ...scope, ...notSuperAdmin, deletedAt: null, termsAcceptedAt: { not: null } },
        select: { id: true, firstName: true, lastName: true, role: true, status: true, requestedCode: true, memberCode: true, rejectedAt: true, changesNote: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ]);
    const count = (rows: Array<{ role: UserRole; _count: number }>, role: UserRole) => rows.find((row) => row.role === role)?._count ?? 0;
    return {
      pending: { total: pending.reduce((sum, row) => sum + row._count, 0), ...Object.fromEntries(STAFF.map((role) => [role, count(pending, role)])) },
      active: Object.fromEntries([...STAFF, UserRole.ADMIN].map((role) => [role, count(active, role)])),
      unusedIds,
      recent: recent.map((row) => ({
        id: row.id, name: nameOf(row), role: row.role, memberCode: row.memberCode ?? row.requestedCode, createdAt: row.createdAt,
        status: this.statusOf(row),
      })),
    };
  }

  private statusOf(row: Pick<User, "status" | "rejectedAt" | "changesNote"> & { deletedAt?: Date | null }) {
    if (row.deletedAt) return "DELETED" as const;
    if (row.status === UserStatus.PENDING_APPROVAL) return row.changesNote ? ("CHANGES_REQUESTED" as const) : ("PENDING" as const);
    if (row.rejectedAt) return "REJECTED" as const;
    return row.status === UserStatus.ACTIVE ? ("ACTIVE" as const) : ("SUSPENDED" as const);
  }

  /* ---------- Pending approvals ---------- */

  async approvals(query: ApprovalsQueryDto, user: AuthenticatedUser, reach: Reach) {
    const rows = await this.prisma.user.findMany({
      where: { ...this.scope(user, reach, query.organizationId), ...(query.role && reach === "EVERYONE" ? { role: query.role } : {}), status: UserStatus.PENDING_APPROVAL, deletedAt: null },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    return rows.map((row) => {
      const details = (row.enrollment ?? {}) as { resubmittedAt?: string; idMismatch?: string[] };
      return {
        id: row.id,
        name: nameOf(row),
        role: row.role,
        memberCode: row.requestedCode ?? row.memberCode,
        phone: row.phone,
        hospital: row.organization,
        createdAt: row.createdAt,
        emailVerified: Boolean(row.emailVerifiedAt),
        joiningAnotherHospital: Boolean(row.primaryUserId),
        changesRequested: Boolean(row.changesNote),
        resubmittedAt: details.resubmittedAt ?? null,
        idMismatch: details.idMismatch ?? [],
      };
    });
  }

  /** Everything from the person's sign-up form. The CNIC is masked; only administrators can reveal it. */
  async details(id: string, user: AuthenticatedUser, reach: Reach) {
    const person = await this.prisma.user.findFirst({
      where: { id, ...this.scope(user, reach) },
      include: {
        organization: { select: { id: true, name: true, currency: true } },
        primaryUser: { select: { isSuperAdmin: true, nationalIdEncrypted: true } },
        providerProfile: { select: { specialty: true, experienceYears: true, qualifications: true, licenseNumber: true, consultationFee: true, weeklySchedule: true } },
        patientProfile: { select: { id: true, nationalIdEncrypted: true } },
      },
    });
    if (!person || person.isSuperAdmin || person.primaryUser?.isSuperAdmin) throw new NotFoundException("That person wasn't found.");
    const enrollment = (person.enrollment ?? {}) as DoctorDetails & { idMismatch?: string[]; resubmittedAt?: string };
    const code = person.requestedCode ?? person.memberCode;
    const issued = code && person.role !== UserRole.PATIENT ? await this.prisma.memberId.findUnique({ where: { code } }) : null;
    const secret = this.config.get<string>("DATA_ENCRYPTION_KEY");
    const stored = this.storedCnic(person);
    const provider = person.providerProfile;
    return {
      id: person.id,
      role: person.role,
      status: this.statusOf(person),
      hospital: { id: person.organization.id, name: person.organization.name },
      memberCode: code,
      firstName: person.firstName,
      lastName: person.lastName,
      fatherName: person.fatherName,
      phone: person.phone,
      age: person.age,
      gender: person.gender,
      address: person.address,
      emergencyPhone: person.emergencyPhone,
      email: person.email.endsWith(".invalid") ? null : person.email,
      emailVerified: Boolean(person.emailVerifiedAt),
      cnic: maskCnic(revealNationalId(stored, secret)),
      canRevealCnic: reach === "EVERYONE" && Boolean(stored),
      doctor: person.role === UserRole.DOCTOR
        ? {
            specialty: provider?.specialty ?? enrollment.specialty ?? null,
            experienceYears: provider?.experienceYears ?? enrollment.experienceYears ?? null,
            qualification: provider?.qualifications ?? enrollment.qualification ?? null,
            licenseNumber: provider?.licenseNumber ?? enrollment.licenseNumber ?? null,
            consultationFee: provider?.consultationFee?.toFixed(2) ?? (enrollment.consultationFee === undefined ? null : enrollment.consultationFee.toFixed(2)),
            currency: person.organization.currency,
            timings: enrollment.timings ?? this.timingsFrom(provider?.weeklySchedule),
          }
        : null,
      shift: person.role === UserRole.RECEPTIONIST ? person.shift : null,
      createdAt: person.createdAt,
      termsAcceptedAt: person.termsAcceptedAt,
      lastLoginAt: person.lastLoginAt,
      locked: Boolean(person.lockedUntil && person.lockedUntil > new Date()),
      changesNote: person.changesNote,
      resubmittedAt: enrollment.resubmittedAt ?? null,
      rejectionReason: person.rejectionReason,
      // What the administrator expected when making the ID, and what doesn't match.
      expected: issued ? { firstName: issued.firstName, lastName: issued.lastName, phone: issued.phone, note: reach === "EVERYONE" ? issued.note : null } : null,
      idMismatch: enrollment.idMismatch ?? [],
      joiningAnotherHospital: Boolean(person.primaryUserId),
    };
  }

  /** On the person's main account, their profile, or their chart. */
  private storedCnic(person: { nationalIdEncrypted: string | null; primaryUser: { nationalIdEncrypted: string | null } | null; patientProfile: { nationalIdEncrypted: string | null } | null }) {
    return person.nationalIdEncrypted ?? person.primaryUser?.nationalIdEncrypted ?? person.patientProfile?.nationalIdEncrypted ?? null;
  }

  /** Simple Monday-to-Sunday hours back into days + one From/To, when every day is the same. */
  private timingsFrom(schedule: Prisma.JsonValue | undefined) {
    const week = (schedule ?? {}) as Record<string, Array<{ start: string; end: string }>>;
    const days = Object.keys(week).filter((day) => week[day]?.length);
    if (!days.length) return null;
    const first = week[days[0]][0];
    return { days, start: first.start, end: first.end };
  }

  /** Administrators only. Every reveal is in the audit log. */
  async revealCnic(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.prisma.user.findFirst({
      where: { id, ...this.scope(user, "EVERYONE") },
      include: { primaryUser: { select: { isSuperAdmin: true, nationalIdEncrypted: true } }, patientProfile: { select: { nationalIdEncrypted: true } } },
    });
    if (!person || person.isSuperAdmin || person.primaryUser?.isSuperAdmin) throw new NotFoundException("That person wasn't found.");
    const cnic = revealNationalId(this.storedCnic(person), this.config.get<string>("DATA_ENCRYPTION_KEY"));
    if (!cnic) throw new NotFoundException("There's no CNIC saved for this person.");
    await this.audit(this.prisma, user, person.organizationId, "CNIC_REVEALED", person.id, {}, ipAddress);
    return { cnic };
  }

  /* ---------- Answering a request ---------- */

  async approve(id: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    await this.target(id, user, reach);
    return this.enrollment.approve(id, user, ipAddress);
  }

  async reject(id: string, reason: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    await this.target(id, user, reach);
    return this.enrollment.reject(id, user, ipAddress, reason);
  }

  async requestChanges(id: string, note: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    await this.target(id, user, reach);
    return this.enrollment.requestChanges(id, user, note, ipAddress);
  }

  /* ---------- Sign-in help ---------- */

  /**
   * A single-use link (30 minutes) to choose a new password, sent by email or text, or returned
   * to copy and share. The administrator never sees or sets the password itself.
   */
  async resetLink(id: string, via: "EMAIL" | "SMS" | "COPY", user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    const person = await this.target(id, user, reach);
    if (person.status === UserStatus.PENDING_APPROVAL || person.rejectedAt) throw new BadRequestException("Answer this person's sign-up first.");
    const account = await this.prisma.user.findUniqueOrThrow({ where: { id: person.primaryUserId ?? person.id } });
    if (via === "EMAIL") {
      if (!this.mail.isConfigured()) throw new ServiceUnavailableException("Email isn't set up on this server. Copy the link instead.");
      if (account.email.endsWith(".invalid")) throw new BadRequestException("This person has no email address. Send a text or copy the link.");
    }
    if (via === "SMS") {
      if (!this.sms || !(await this.sms.isConfigured(person.organizationId))) throw new ServiceUnavailableException("Text messages (Twilio) aren't set up for this hospital. Copy the link instead.");
      if (!(account.phone ?? person.phone)) throw new BadRequestException("This person has no phone number. Send an email or copy the link.");
    }
    const { link, expiresAt } = await this.verification.issueResetLink(account);
    const hospital = await this.prisma.organization.findUniqueOrThrow({ where: { id: person.organizationId }, select: { name: true } });
    if (via === "EMAIL") {
      const text = `${hospital.name} sent you a link to choose a new MedSync password. It works once, for 30 minutes:\n${link}\n\nIf you didn't ask for help signing in, contact the hospital.`;
      await this.mail.send({
        to: account.email,
        subject: "Choose a new MedSync password",
        text,
        html: emailLayout("Choose a new password", `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(hospital.name)} sent you a link to choose a new password. It works once, for 30 minutes.</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#438bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Choose a new password</a></p>
<p style="margin:0;line-height:1.6;color:#718096">If you didn't ask for help signing in, contact the hospital.</p>`),
      });
    }
    if (via === "SMS") await this.sms!.send(person.organizationId, (account.phone ?? person.phone)!, `MedSync - ${hospital.name}: choose a new password (works once, 30 min): ${link}`);
    await this.audit(this.prisma, user, person.organizationId, "RESET_LINK_SENT", person.id, { via }, ipAddress);
    return { via, expiresAt, ...(via === "COPY" ? { link } : {}) };
  }

  /**
   * The verification email didn't arrive (spam folder, a typo, a busy mailbox): send a new code.
   * Within a minute of the last one nothing new is sent, and the answer says how long to wait.
   */
  async resendVerificationCode(id: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    const person = await this.target(id, user, reach);
    const account = await this.prisma.user.findUniqueOrThrow({ where: { id: person.primaryUserId ?? person.id } });
    if (account.emailVerifiedAt) throw new BadRequestException("This email is already verified.");
    if (account.email.endsWith(".invalid")) throw new BadRequestException("This person has no email address.");
    const sent = await this.verification.sendCode(account);
    if (sent) await this.audit(this.prisma, user, person.organizationId, "VERIFICATION_CODE_RESENT", person.id, {}, ipAddress);
    return { sent, email: account.email, waitSeconds: sent ? 0 : RESEND_COOLDOWN_SECONDS };
  }

  /**
   * When the code never arrives: the administrator (or receptionist, for patients) confirms the
   * email belongs to this person, for example by calling them. It's recorded in the audit log.
   */
  async confirmEmail(id: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    const person = await this.target(id, user, reach);
    if (person.rejectedAt) throw new BadRequestException("This sign-up was rejected.");
    const accountId = person.primaryUserId ?? person.id;
    const account = await this.prisma.user.findUniqueOrThrow({ where: { id: accountId }, select: { email: true, emailVerifiedAt: true } });
    if (account.emailVerifiedAt) return { confirmed: true };
    if (account.email.endsWith(".invalid")) throw new BadRequestException("This person has no email address.");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: accountId }, data: { emailVerifiedAt: new Date() } });
      await tx.emailVerificationCode.deleteMany({ where: { userId: accountId } });
      await this.audit(tx, user, person.organizationId, "EMAIL_CONFIRMED_BY_STAFF", person.id, { email: account.email }, ipAddress);
    });
    return { confirmed: true };
  }

  /** After too many wrong passwords. */
  async unlock(id: string, user: AuthenticatedUser, reach: Reach, ipAddress?: string) {
    const person = await this.target(id, user, reach);
    await this.prisma.user.update({ where: { id: person.primaryUserId ?? person.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await this.audit(this.prisma, user, person.organizationId, "ACCOUNT_UNLOCKED", person.id, {}, ipAddress);
    return { unlocked: true };
  }

  /** Ends every session for this hospital at once. They can sign in again. */
  async forceLogout(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.target(id, user, "EVERYONE");
    await this.prisma.$transaction(async (tx) => {
      await this.profiles.endSessions([person.id], "FORCED_LOGOUT", tx);
      await this.audit(tx, user, person.organizationId, "FORCED_LOGOUT", person.id, {}, ipAddress);
    });
    return { signedOut: true };
  }

  /**
   * Soft delete: the person can't sign in and leaves every list, but their records, sign-up and
   * audit history stay.
   */
  async remove(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.target(id, user, "EVERYONE");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: person.id },
        data: { deletedAt: new Date(), status: UserStatus.INACTIVE, accessOffBy: user.isSuperAdmin ? "PLATFORM" : "HOSPITAL" },
      });
      await this.profiles.endSessions([person.id], "ACCOUNT_DELETED", tx);
      if (person.role === UserRole.BILLING_SPECIALIST || person.viaAgencyId) await this.profiles.syncAgency(tx, person.viaAgencyId ?? person.organizationId);
      await this.audit(tx, user, person.organizationId, "PERSON_DELETED", person.id, { role: person.role }, ipAddress);
    });
    return { deleted: true };
  }

  /* ---------- IDs ---------- */

  async ids(query: IdsQueryDto, user: AuthenticatedUser) {
    const scope = this.scope(user, "EVERYONE", query.organizationId);
    const now = new Date();
    const status: Prisma.MemberIdWhereInput = query.status === "UNUSED"
      ? { status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
      : query.status === "EXPIRED" ? { status: "AVAILABLE", expiresAt: { lte: now } }
        : query.status === "USED" ? { status: "CLAIMED" }
          : query.status === "REVOKED" ? { status: "DELETED" } : {};
    const rows = await this.prisma.memberId.findMany({
      where: { organizationId: scope.organizationId as string | undefined, ...(query.role ? { role: query.role } : {}), ...status },
      include: { organization: { select: { id: true, name: true, joinCode: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const claimers = await this.prisma.user.findMany({
      where: { id: { in: rows.map((row) => row.claimedById).filter((value): value is string => Boolean(value)) } },
      select: { id: true, firstName: true, lastName: true },
    });
    return rows.map((row) => ({
      code: row.code,
      role: row.role,
      hospital: row.organization,
      expected: { firstName: row.firstName, lastName: row.lastName, phone: row.phone, email: row.email },
      note: row.note,
      status: row.status === "CLAIMED" ? "USED" : row.status === "DELETED" ? "REVOKED" : row.expiresAt && row.expiresAt <= now ? "EXPIRED" : "UNUSED",
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      usedBy: (() => {
        const person = claimers.find((item) => item.id === row.claimedById);
        return person ? { id: person.id, name: nameOf(person) } : null;
      })(),
      usedAt: row.claimedAt,
    }));
  }

  /** A patient chart with only an ID (names and phone optional), ready for a QR code. */
  async newPatientId(dto: NewPatientIdDto, user: AuthenticatedUser, ipAddress?: string) {
    const phone = dto.phone?.trim() ? requirePhone(dto.phone) : null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const chart = await tx.patient.create({
          data: { organizationId: user.organizationId, firstName: dto.firstName?.trim() ?? "", lastName: dto.lastName?.trim() ?? "", phone },
          select: { id: true, memberCode: true, firstName: true, lastName: true },
        });
        await tx.auditEvent.create({
          data: { organizationId: user.organizationId, actorUserId: user.id, action: "PATIENT_ID_CREATED", entityType: "Patient", entityId: chart.id, ipAddress },
        });
        return chart;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("Try again: that ID was just taken.");
      throw error;
    }
  }
}
