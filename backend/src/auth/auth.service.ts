import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { OrganizationStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { timingSafeEqual } from "node:crypto";
import { AcceptInvitationDto } from "./dto/accept-invitation.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterOrganizationDto } from "./dto/register-organization.dto";
import { RegisterPatientDto } from "./dto/register-patient.dto";
import { RegisterStaffDto } from "./dto/register-staff.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { VerifyEmailDto } from "./dto/email-verification.dto";
import { AuthenticatedUser } from "./auth.types";
import { createOpaqueToken, hashToken } from "./tokens";
import { TwoFactorService } from "./two-factor.service";
import { CODE_TTL_MINUTES, RESEND_COOLDOWN_SECONDS, VerificationService } from "./verification.service";
import { MailService } from "../mail/mail.service";
import { NotificationService } from "../notifications/notification.service";
import { avatarUrlFor } from "../me/avatar.storage";
import { resolvePreferences } from "../me/preferences";
import { PrismaService } from "../prisma/prisma.service";

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
/** A rotated refresh token presented within this window is a concurrent tab, not theft. */
const ROTATION_GRACE_MS = 30_000;
const BCRYPT_ROUNDS = 12;
// Compared against when the email is unknown so response timing does not reveal accounts.
const dummyHash = hash("medsync-timing-equalizer", BCRYPT_ROUNDS);

/** Another tab already rotated this session; its cookies must be left in place. */
export class StaleRefreshException extends UnauthorizedException {
  constructor() {
    super("The session was refreshed elsewhere. Retry the request.");
  }
}

export type ClientContext = { ipAddress?: string; userAgent?: string };

export type IssuedSession = {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: { id: string; organizationId: string; email: string; role: UserRole };
};

/** Sign-up created the account; it opens only after the emailed code is verified. */
export type VerificationPending = { verificationRequired: true; email: string };

type VerificationRecipient = { id: string; organizationId: string; email: string; firstName: string | null };

const ROLE_NAMES: Record<UserRole, string> = {
  ADMIN: "Admin",
  DOCTOR: "Doctor",
  PATIENT: "Patient",
  RECEPTIONIST: "Receptionist",
  BILLING_SPECIALIST: "Billing Specialist",
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationService,
    private readonly mail: MailService,
    private readonly verification: VerificationService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async registerOrganization(dto: RegisterOrganizationDto, client: ClientContext) {
    const expectedToken = this.config.get<string>("BOOTSTRAP_TOKEN");
    if (!expectedToken) {
      throw new ServiceUnavailableException("Organization bootstrap is not enabled.");
    }

    const supplied = Buffer.from(dto.bootstrapToken);
    const expected = Buffer.from(expectedToken);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException("The bootstrap token is invalid.");
    }

    const email = dto.email.trim().toLowerCase();
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);

    try {
      const user = await this.prisma.$transaction(
        async (transaction) => {
          if (await transaction.organization.count() > 0) {
            throw new ServiceUnavailableException(
              "The one-time organization bootstrap has already been used."
            );
          }

          const organization = await transaction.organization.create({
            data: {
              name: dto.organizationName.trim(),
              slug: dto.organizationSlug.trim().toLowerCase(),
              users: {
                create: {
                  email,
                  passwordHash,
                  role: UserRole.ADMIN,
                  status: UserStatus.ACTIVE,
                  passwordChangedAt: new Date(),
                },
              },
            },
            include: { users: { take: 1 } },
          });
          const created = organization.users[0];
          await transaction.auditEvent.create({
            data: {
              organizationId: created.organizationId,
              actorUserId: created.id,
              action: "ORGANIZATION_BOOTSTRAPPED",
              entityType: "Organization",
              entityId: organization.id,
              ipAddress: client.ipAddress,
            },
          });
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      return this.startSession(user, client);
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException("The organization slug or email is already registered.");
      }
      throw error;
    }
  }

  /** What the sign-up forms need to know. Never reveals the default practice code itself. */
  async registrationOptions() {
    const defaultCode = this.defaultPracticeCode();
    const defaultOrganization = defaultCode
      ? await this.prisma.organization.findFirst({
          where: { slug: defaultCode, status: OrganizationStatus.ACTIVE },
          select: { id: true },
        })
      : null;
    return {
      practiceCodeRequired: !defaultOrganization,
      emailDeliveryConfigured: this.mail.isConfigured(),
    };
  }

  async registerPatient(dto: RegisterPatientDto, client: ClientContext): Promise<VerificationPending> {
    const dateOfBirth = new Date(dto.dateOfBirth);
    if (Number.isNaN(dateOfBirth.getTime()) || dateOfBirth > new Date()) {
      throw new BadRequestException("Date of birth must be a valid date in the past.");
    }
    // Without email delivery the account could never be verified; refuse before creating it.
    this.mail.assertConfigured();

    const organization = await this.resolveOrganization(dto.practiceCode);
    if (!organization.allowPatientSelfRegistration) {
      throw new BadRequestException("This practice is not accepting online patient registration. Please contact the front desk.");
    }

    const email = dto.email.trim().toLowerCase();
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);

    // Self-registration always creates a new patient profile. It never links to an
    // existing chart by matching name or date of birth; staff link records through
    // a portal invitation instead, so nobody can claim another person's records.
    let user: VerificationRecipient;
    try {
      user = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            organizationId: organization.id,
            email,
            passwordHash,
            role: UserRole.PATIENT,
            status: UserStatus.ACTIVE,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            phone: dto.phone?.trim() || null,
            passwordChangedAt: new Date(),
          },
        });
        const patient = await transaction.patient.create({
          data: {
            organizationId: organization.id,
            userId: created.id,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            dateOfBirth,
            email,
            phone: dto.phone?.trim() || null,
          },
          select: { id: true },
        });
        await transaction.auditEvent.create({
          data: {
            organizationId: organization.id,
            actorUserId: created.id,
            action: "PATIENT_SELF_REGISTERED",
            entityType: "Patient",
            entityId: patient.id,
            ipAddress: client.ipAddress,
          },
        });
        return created;
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException("An account with this email already exists. Log in instead.");
      }
      throw error;
    }

    await this.verification.sendCode(user);
    return { verificationRequired: true, email };
  }

  /** Staff sign-up: verified email first, then an administrator approves the account and confirms its role. */
  async registerStaff(dto: RegisterStaffDto, client: ClientContext): Promise<VerificationPending> {
    this.mail.assertConfigured();
    const organization = await this.resolveOrganization(dto.practiceCode);
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);

    let user: VerificationRecipient;
    try {
      user = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            organizationId: organization.id,
            email,
            passwordHash,
            role: dto.requestedRole,
            status: UserStatus.PENDING_APPROVAL,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            passwordChangedAt: new Date(),
          },
        });
        await transaction.auditEvent.create({
          data: {
            organizationId: organization.id,
            actorUserId: created.id,
            action: "STAFF_ACCESS_REQUESTED",
            entityType: "User",
            entityId: created.id,
            details: { requestedRole: dto.requestedRole },
            ipAddress: client.ipAddress,
          },
        });
        return created;
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException("An account with this email already exists. Log in instead.");
      }
      throw error;
    }

    await this.verification.sendCode(user);
    return { verificationRequired: true, email };
  }

  /** Verifies the emailed code. Active accounts are signed in; staff requests then wait for approval. */
  async verifyEmail(dto: VerifyEmailDto, client: ClientContext): Promise<IssuedSession | { pendingApproval: true }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      include: { organization: { select: { status: true } }, patientProfile: { select: { id: true } } },
    });
    if (!user || user.status === UserStatus.INACTIVE || user.organization.status !== OrganizationStatus.ACTIVE) {
      // Same response as a missing code, so this can't be used to discover accounts.
      throw new BadRequestException({ code: "CODE_MISSING", message: "There's no active code for this email. Request a new one." });
    }
    if (user.emailVerifiedAt) {
      throw new ConflictException({ code: "ALREADY_VERIFIED", message: "This email is already verified. Log in to continue." });
    }

    await this.verification.consumeCode(user.id, dto.code);
    await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await this.audit(user.organizationId, user.id, "EMAIL_VERIFIED", "User", user.id, client.ipAddress);

    if (user.status === UserStatus.PENDING_APPROVAL) {
      await this.notifications.notifyRoles(user.organizationId, [UserRole.ADMIN], {
        type: "STAFF_ACCESS_REQUESTED",
        title: "New staff access request",
        body: `${user.firstName} ${user.lastName} (${user.email}) asked to join as ${user.role.replaceAll("_", " ").toLowerCase()}. Review and approve it in User Management.`,
        link: "/dashboard/admin/users",
      });
      return { pendingApproval: true };
    }

    if (user.role === UserRole.PATIENT && user.patientProfile) {
      // Front-desk staff review self-registered charts (insurance, duplicates).
      await this.notifications.notifyRoles(user.organizationId, [UserRole.ADMIN, UserRole.RECEPTIONIST], {
        type: "PATIENT_SELF_REGISTERED",
        title: "New patient registered online",
        body: `${user.firstName} ${user.lastName} created a portal account. Review their details and insurance.`,
        link: `/dashboard/patients/${user.patientProfile.id}`,
      });
    }
    return this.startSession(user, client);
  }

  /** Always answers the same way so it can't be used to discover accounts. */
  async resendVerification(email: string) {
    this.mail.assertConfigured();
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, organizationId: true, email: true, firstName: true, status: true, emailVerifiedAt: true },
    });
    if (user && !user.emailVerifiedAt && user.status !== UserStatus.INACTIVE) {
      await this.verification.sendCode(user);
    }
    return { resendAvailableInSeconds: RESEND_COOLDOWN_SECONDS, expiresInMinutes: CODE_TTL_MINUTES };
  }

  /** Always answers the same way so it can't be used to discover accounts. */
  async forgotPassword(email: string, client: ClientContext) {
    this.mail.assertConfigured();
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: {
        id: true, organizationId: true, email: true, firstName: true, status: true,
        organization: { select: { status: true } },
      },
    });
    if (user && user.status !== UserStatus.INACTIVE && user.organization.status === OrganizationStatus.ACTIVE) {
      await this.verification.sendPasswordReset(user);
      await this.audit(user.organizationId, user.id, "PASSWORD_RESET_REQUESTED", "User", user.id, client.ipAddress);
    }
    return { sent: true };
  }

  async resetPassword(dto: ResetPasswordDto, client: ClientContext) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
      include: { user: { select: { role: true, status: true, emailVerifiedAt: true } } },
    });
    if (!record || record.usedAt || record.user.status === UserStatus.INACTIVE) {
      throw new BadRequestException({ code: "RESET_INVALID", message: "This reset link is not valid. Request a new one." });
    }
    if (record.expiresAt <= new Date()) {
      throw new GoneException({ code: "RESET_EXPIRED", message: "This reset link has expired. Request a new one." });
    }

    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      const claimed = await transaction.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException({ code: "RESET_INVALID", message: "This reset link has already been used." });
      }
      await transaction.passwordResetToken.deleteMany({ where: { userId: record.userId, usedAt: null } });
      await transaction.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
          // Opening the emailed link proves control of the address.
          emailVerifiedAt: record.user.emailVerifiedAt ?? now,
        },
      });
      // A reset ends every existing session, including any an attacker may hold.
      await transaction.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: "PASSWORD_RESET" },
      });
    });
    await this.audit(record.organizationId, record.userId, "PASSWORD_RESET_COMPLETED", "User", record.userId, client.ipAddress);
    return { success: true, role: record.user.role };
  }

  async previewInvitation(token: string) {
    const invitation = await this.findUsableInvitation(token);
    return {
      email: invitation.email,
      role: invitation.role,
      firstName: invitation.firstName,
      lastName: invitation.lastName,
      organizationName: invitation.organization.name,
      expiresAt: invitation.expiresAt,
    };
  }

  async acceptInvitation(dto: AcceptInvitationDto, client: ClientContext) {
    const invitation = await this.findUsableInvitation(dto.token);
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);

    try {
      const user = await this.prisma.$transaction(async (transaction) => {
        // Claim the invitation atomically so it cannot be accepted twice.
        const claimed = await transaction.invitation.updateMany({
          where: { id: invitation.id, acceptedAt: null, revokedAt: null },
          data: { acceptedAt: new Date() },
        });
        if (claimed.count !== 1) throw new GoneException("This invitation has already been used.");

        const created = await transaction.user.create({
          data: {
            organizationId: invitation.organizationId,
            email: invitation.email,
            passwordHash,
            role: invitation.role,
            status: UserStatus.ACTIVE,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            // The invitation link was delivered to this address.
            emailVerifiedAt: new Date(),
            passwordChangedAt: new Date(),
          },
        });

        if (invitation.patientId) {
          const linked = await transaction.patient.updateMany({
            where: { id: invitation.patientId, organizationId: invitation.organizationId, userId: null },
            data: { userId: created.id },
          });
          if (linked.count !== 1) {
            throw new ConflictException("This patient record is already linked to a portal account.");
          }
        }

        if (invitation.providerId) {
          const linked = await transaction.provider.updateMany({
            where: { id: invitation.providerId, organizationId: invitation.organizationId, userId: null },
            data: { userId: created.id },
          });
          if (linked.count !== 1) {
            throw new ConflictException("This provider record is already linked to an account.");
          }
        }

        await transaction.auditEvent.create({
          data: {
            organizationId: invitation.organizationId,
            actorUserId: created.id,
            action: "INVITATION_ACCEPTED",
            entityType: "Invitation",
            entityId: invitation.id,
            details: { role: invitation.role },
            ipAddress: client.ipAddress,
          },
        });
        return created;
      });

      await this.notifications.notifyUser(invitation.organizationId, invitation.invitedById, {
        type: "INVITATION_ACCEPTED",
        title: "Invitation accepted",
        body: `${user.firstName} ${user.lastName} (${user.email}) joined as ${invitation.role.replaceAll("_", " ").toLowerCase()}.`,
      });

      return this.startSession(user, client);
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException("An account with this email already exists. Sign in instead.");
      }
      throw error;
    }
  }

  async login(dto: LoginDto, client: ClientContext) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { organization: { select: { status: true } } },
    });
    const now = new Date();
    const locked = Boolean(user?.lockedUntil && user.lockedUntil > now);
    const passwordMatches = await compare(dto.password, user?.passwordHash ?? await dummyHash);

    // Pending staff requests get specific guidance below, but only once the password is proven.
    const allowed =
      user && !locked && passwordMatches &&
      (user.status === UserStatus.ACTIVE || user.status === UserStatus.PENDING_APPROVAL) &&
      user.organization.status === OrganizationStatus.ACTIVE;

    if (!allowed) {
      if (user && !locked && !passwordMatches) {
        const failures = user.failedLoginCount + 1;
        await this.prisma.user.update({
          where: { id: user.id },
          data: failures >= MAX_FAILED_LOGINS
            ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60_000) }
            : { failedLoginCount: failures },
        });
      }
      await this.audit(
        user?.organizationId ?? null,
        user?.id ?? null,
        locked ? "AUTH_LOGIN_LOCKED" : "AUTH_LOGIN_FAILED",
        user ? "User" : "Authentication",
        user?.id ?? "unknown",
        client.ipAddress,
      );
      // One message for every failure so responses do not reveal which accounts exist.
      throw new UnauthorizedException(
        `Email or password is incorrect. After ${MAX_FAILED_LOGINS} failed attempts, sign-in is paused for ${LOCKOUT_MINUTES} minutes.`
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });

    // The checks below run only after the password is proven, so their specific
    // messages reveal nothing to someone who doesn't already hold the credentials.
    if (dto.portal && dto.portal !== user.role) {
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_WRONG_PORTAL", "User", user.id, client.ipAddress);
      throw new ForbiddenException({
        code: "WRONG_PORTAL",
        message: `This account can't sign in through the ${ROLE_NAMES[dto.portal]} portal. Use the ${ROLE_NAMES[user.role]} portal instead.`,
        role: user.role,
      });
    }

    if (!user.emailVerifiedAt) {
      await this.verification.sendCode(user);
      throw new ForbiddenException({
        code: "EMAIL_NOT_VERIFIED",
        message: "Verify your email address to continue. We've sent a code to your inbox.",
        email: user.email,
      });
    }

    if (user.status === UserStatus.PENDING_APPROVAL) {
      throw new ForbiddenException({
        code: "PENDING_APPROVAL",
        message: "Your email is verified. An administrator still needs to approve your account before you can sign in.",
      });
    }

    if (user.totpEnabledAt) {
      // Password proven; the session starts only after the authenticator code (completeTwoFactor).
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_2FA_CHALLENGED", "User", user.id, client.ipAddress);
      const challenge = await this.jwt.signAsync(
        { sub: user.id, org: user.organizationId, purpose: "2fa" },
        { secret: this.challengeSecret(), expiresIn: "5m" },
      );
      return { twoFactorRequired: true as const, challenge };
    }

    await this.audit(user.organizationId, user.id, "AUTH_LOGIN_SUCCEEDED", "User", user.id, client.ipAddress);
    return this.startSession(user, client);
  }

  /** Separate from the access-token secret, so a challenge can never be used as a session. */
  private challengeSecret() {
    return `${this.config.getOrThrow<string>("JWT_ACCESS_SECRET")}:2fa-challenge`;
  }

  /** Second step of sign-in: the authenticator or recovery code for a valid challenge. */
  async completeTwoFactor(challenge: string, code: string, client: ClientContext): Promise<IssuedSession> {
    let payload: { sub: string; org: string; purpose: string };
    try {
      payload = await this.jwt.verifyAsync(challenge, { secret: this.challengeSecret() });
    } catch {
      throw new UnauthorizedException("This sign-in has expired. Enter your email and password again.");
    }
    if (payload.purpose !== "2fa") throw new UnauthorizedException("Sign in again.");
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, organizationId: payload.org },
      include: { organization: { select: { status: true } } },
    });
    const now = new Date();
    if (!user || user.status !== UserStatus.ACTIVE || user.organization.status !== OrganizationStatus.ACTIVE) {
      throw new UnauthorizedException("Sign in again.");
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new UnauthorizedException(`Too many attempts. Sign-in is paused for ${LOCKOUT_MINUTES} minutes.`);
    }
    if (!(await this.twoFactor.check(user, code))) {
      // Wrong codes count toward the same lockout as wrong passwords.
      const failures = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: failures >= MAX_FAILED_LOGINS
          ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60_000) }
          : { failedLoginCount: failures },
      });
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_2FA_FAILED", "User", user.id, client.ipAddress);
      throw new UnauthorizedException("That code didn't match. Use the newest code from your authenticator app, or a recovery code.");
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await this.audit(user.organizationId, user.id, "AUTH_LOGIN_SUCCEEDED", "User", user.id, client.ipAddress);
    return this.startSession(user, client);
  }

  async refresh(refreshToken: string | null, client: ClientContext): Promise<IssuedSession> {
    if (!refreshToken) throw new UnauthorizedException("Please sign in again.");

    const tokenHash = hashToken(refreshToken);
    const session = await this.prisma.session.findFirst({
      where: { OR: [{ refreshTokenHash: tokenHash }, { previousTokenHash: tokenHash }] },
      include: { user: { include: { organization: { select: { status: true } } } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException("Please sign in again.");
    }

    if (session.previousTokenHash === tokenHash) {
      const rotatedRecently =
        session.rotatedAt && Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS;
      if (rotatedRecently) {
        // Another tab rotated this session moments ago and already holds the new cookie.
        throw new StaleRefreshException();
      }

      // An old refresh token was replayed: treat as theft and end the session.
      await this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date(), revokedReason: "REFRESH_TOKEN_REUSE" },
      });
      await this.audit(
        session.organizationId, session.userId, "AUTH_REFRESH_REUSE_DETECTED",
        "Session", session.id, client.ipAddress,
      );
      throw new UnauthorizedException("Please sign in again.");
    }

    const { user } = session;
    if (user.status !== UserStatus.ACTIVE || user.organization.status !== OrganizationStatus.ACTIVE) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date(), revokedReason: "ACCOUNT_INACTIVE" },
      });
      throw new UnauthorizedException("The account is inactive or unavailable.");
    }

    const nextToken = createOpaqueToken();
    const rotated = await this.prisma.session.updateMany({
      where: { id: session.id, refreshTokenHash: tokenHash, revokedAt: null },
      data: {
        previousTokenHash: tokenHash,
        refreshTokenHash: hashToken(nextToken),
        rotatedAt: new Date(),
        lastUsedAt: new Date(),
        ipAddress: client.ipAddress,
        userAgent: client.userAgent?.slice(0, 300),
      },
    });
    if (rotated.count !== 1) {
      throw new StaleRefreshException();
    }

    return {
      accessToken: await this.signAccessToken(user.id, user.organizationId, session.id),
      refreshToken: nextToken,
      refreshExpiresAt: session.expiresAt,
      user: { id: user.id, organizationId: user.organizationId, email: user.email, role: user.role },
    };
  }

  async logout(refreshToken: string | null, client: ClientContext): Promise<void> {
    if (!refreshToken) return;

    const tokenHash = hashToken(refreshToken);
    const session = await this.prisma.session.findFirst({
      where: { refreshTokenHash: tokenHash, revokedAt: null },
      select: { id: true, organizationId: true, userId: true },
    });
    if (!session) return;

    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), revokedReason: "SIGNED_OUT" },
    });
    await this.audit(session.organizationId, session.userId, "AUTH_LOGOUT", "Session", session.id, client.ipAddress);
  }

  async currentUser(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: user.organizationId },
      select: {
        id: true,
        organizationId: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        jobTitle: true,
        avatarKey: true,
        preferences: true,
        organization: { select: { name: true, slug: true, timezone: true, requireTwoFactor: true, idleTimeoutMinutes: true } },
        patientProfile: { select: { id: true } },
        providerProfile: { select: { id: true, specialty: true } },
        totpEnabledAt: true,
      },
    });
    if (!record) throw new NotFoundException("Account not found.");

    const { avatarKey, patientProfile, providerProfile, preferences, totpEnabledAt, organization, ...profile } = record;
    const { requireTwoFactor, ...organizationInfo } = organization;
    return {
      ...profile,
      organization: organizationInfo,
      twoFactor: { enabled: Boolean(totpEnabledAt), required: requireTwoFactor && record.role !== UserRole.PATIENT },
      avatarUrl: avatarUrlFor(record.id, avatarKey),
      preferences: resolvePreferences(preferences),
      patientId: patientProfile?.id ?? null,
      provider: providerProfile ?? null,
      permissions: user.permissions,
    };
  }

  private async findUsableInvitation(token: string) {
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { organization: { select: { name: true, status: true } } },
    });

    if (!invitation || invitation.revokedAt || invitation.organization.status !== OrganizationStatus.ACTIVE) {
      throw new NotFoundException("This invitation link is not valid. Ask your administrator for a new one.");
    }
    if (invitation.acceptedAt) {
      throw new GoneException("This invitation has already been used. Sign in instead.");
    }
    if (invitation.expiresAt <= new Date()) {
      throw new GoneException("This invitation has expired. Ask your administrator for a new one.");
    }
    return invitation;
  }

  private async startSession(
    user: { id: string; organizationId: string; email: string; role: UserRole },
    client: ClientContext,
  ): Promise<IssuedSession> {
    const refreshToken = createOpaqueToken();
    const ttlDays = Number(this.config.get<string>("REFRESH_TOKEN_TTL_DAYS", "7")) || 7;
    const refreshExpiresAt = new Date(Date.now() + ttlDays * 86_400_000);

    const session = await this.prisma.session.create({
      data: {
        organizationId: user.organizationId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
        ipAddress: client.ipAddress,
        userAgent: client.userAgent?.slice(0, 300),
      },
      select: { id: true },
    });
    // Every way of starting a session (login, registration, invitation, setup) counts as a sign-in.
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    return {
      accessToken: await this.signAccessToken(user.id, user.organizationId, session.id),
      refreshToken,
      refreshExpiresAt,
      user: { id: user.id, organizationId: user.organizationId, email: user.email, role: user.role },
    };
  }

  private defaultPracticeCode(): string | null {
    return this.config.get<string>("DEFAULT_PRACTICE_CODE")?.trim().toLowerCase() || null;
  }

  /**
   * The organization a sign-up joins: the code the person entered, otherwise the
   * server's DEFAULT_PRACTICE_CODE. The default is never sent to the browser.
   */
  private async resolveOrganization(practiceCode: string | undefined) {
    const supplied = practiceCode?.trim().toLowerCase() || null;
    const code = supplied ?? this.defaultPracticeCode();
    if (!code) {
      throw new BadRequestException("Enter the practice code your organization gave you.");
    }

    const organization = await this.prisma.organization.findFirst({
      where: { slug: code, status: OrganizationStatus.ACTIVE },
      select: { id: true, allowPatientSelfRegistration: true },
    });
    if (!organization) {
      if (!supplied) {
        // A misconfigured default is an operator problem; don't echo the value.
        throw new ServiceUnavailableException("Online registration isn't set up on this server yet. Please contact the practice.");
      }
      throw new BadRequestException("That practice code was not recognized. Check it with your organization.");
    }
    return organization;
  }

  private signAccessToken(userId: string, organizationId: string, sessionId: string) {
    return this.jwt.signAsync({ sub: userId, organizationId, sid: sessionId });
  }

  private async audit(
    organizationId: string | null,
    actorUserId: string | null,
    action: string,
    entityType: string,
    entityId: string,
    ipAddress?: string,
  ) {
    await this.prisma.auditEvent.create({
      data: { organizationId, actorUserId, action, entityType, entityId, ipAddress },
    });
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    );
  }
}
