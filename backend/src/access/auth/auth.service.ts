// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: Sign-in, sign-out and session refresh: checks passwords, issues tokens and rotates refresh sessions.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { AccountType, OrganizationStatus, Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { timingSafeEqual } from "node:crypto";
import { AcceptInvitationDto } from "./dto/accept-invitation.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterOrganizationDto } from "./dto/register-organization.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { VerifyEmailDto } from "./dto/email-verification.dto";
import { AuthenticatedUser } from "./auth.types";
import { createOpaqueToken, hashToken } from "./tokens";
import { ProfilesService } from "./profiles.service";
import { FirstSignInHandler, isStandInEmail } from "./starter-key";
import { TwoFactorService } from "./two-factor.service";
import { CODE_TTL_MINUTES, RESEND_COOLDOWN_SECONDS, VerificationService } from "./verification.service";
import { MailService } from "../../platform/mail/mail.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { avatarUrlFor } from "../me/avatar.storage";
import { resolvePreferences } from "../me/preferences";
import { planOf } from "../../platform/common/plan";
import { entitlementsOf, ROLE_PORTAL_NAMES } from "../../platform/common/entitlements";
import { LoginNoticeService } from "./login-notice.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const HOSPITAL_NOT_FOUND = "We couldn't find that hospital. Check the email or code with the hospital.";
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
    private readonly profiles: ProfilesService,
    @Optional() private readonly notices?: LoginNoticeService,
  ) {}

  /** The hospital someone typed on the sign-in page: its email, or its code (any letter case). */
  async findHospital(value: string) {
    const text = value.trim();
    if (!text) return null;
    return this.prisma.organization.findFirst({
      where: {
        deletedAt: null,
        accountType: { not: AccountType.PLATFORM },
        ...(text.includes("@") ? { hospitalEmail: text.toLowerCase() } : { joinCode: text.toUpperCase() }),
      },
      select: { id: true, name: true },
    });
  }

  /** Set by the accounts module, which knows how to open an ID (it depends on this service). */
  private firstSignIn: FirstSignInHandler | null = null;
  setFirstSignInHandler(handler: FirstSignInHandler) {
    this.firstSignIn = handler;
  }

  /**
   * After signing in with the starter key: the person's own password (and email, if the ID had
   * none). Their other sessions end; this one carries on.
   */
  async chooseFirstPassword(
    user: AuthenticatedUser,
    input: { password: string; email?: string; hospitalName?: string; hospitalEmail?: string; hospitalCode?: string },
    client: ClientContext,
  ) {
    const main = await this.prisma.user.findUniqueOrThrow({ where: { id: user.accountId }, select: { id: true, mustChangePassword: true, email: true, organizationId: true, tempPasswordExpiresAt: true } });
    if (!main.mustChangePassword) throw new BadRequestException("Your password is already set. Change it in Settings > Security.");
    const email = input.email?.trim().toLowerCase();
    if (isStandInEmail(main.email) && !email) throw new BadRequestException("Enter your email address.");
    if (email && email !== main.email) {
      const taken = await this.prisma.user.count({ where: { loginEmail: email, id: { not: main.id } } });
      if (taken) throw new ConflictException("Another account already uses this email address.");
    }
    const passwordHash = await hash(input.password, BCRYPT_ROUNDS);
    const now = new Date();
    // A bought hospital's first administrator: the hospital's name, email and (if they like) a new code.
    const hospital = main.tempPasswordExpiresAt && user.permissions.includes("organization.manage")
      ? {
          ...(input.hospitalName?.trim() ? { name: input.hospitalName.trim() } : {}),
          ...(input.hospitalEmail?.trim() ? { hospitalEmail: input.hospitalEmail.trim().toLowerCase() } : {}),
          ...(input.hospitalCode?.trim() ? { joinCode: input.hospitalCode.trim().toUpperCase() } : {}),
        }
      : {};
    const before = Object.keys(hospital).length
      ? await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { hospitalEmail: true, joinCode: true } })
      : null;
    await this.prisma.$transaction(async (tx) => {
      const ids = await this.profiles.ids(main.id, tx);
      await tx.user.update({ where: { id: main.id }, data: { passwordHash, passwordChangedAt: now, mustChangePassword: false, tempPasswordExpiresAt: null, failedLoginCount: 0, lockedUntil: null } });
      if (before) {
        try {
          await tx.organization.update({ where: { id: user.organizationId }, data: hospital });
        } catch (error) {
          if (this.isUniqueConstraintError(error)) throw new ConflictException("That hospital email or code is already used by another hospital.");
          throw error;
        }
        const changed = (action: string, from: string | null, to: string | undefined) =>
          to && to !== from ? tx.auditEvent.create({ data: { organizationId: user.organizationId, actorUserId: user.id, action, entityType: "Organization", entityId: user.organizationId, ipAddress: client.ipAddress, details: { from, to } } }) : null;
        await changed("HOSPITAL_EMAIL_CHANGED", before.hospitalEmail, hospital.hospitalEmail);
        await changed("HOSPITAL_CODE_CHANGED", before.joinCode, hospital.joinCode);
      }
      if (email && email !== main.email) await tx.user.updateMany({ where: { id: { in: ids } }, data: { email } });
      await tx.session.updateMany({
        where: { userId: { in: ids }, revokedAt: null, id: { not: user.sessionId } },
        data: { revokedAt: now, revokedReason: "PASSWORD_CHANGED" },
      });
    });
    await this.audit(user.organizationId, user.id, "AUTH_FIRST_PASSWORD_SET", "User", user.id, client.ipAddress);
    return { saved: true };
  }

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

  /** Checks the emailed code. The accounts module then decides whether the sign-up can open. */
  async verifyEmail(dto: VerifyEmailDto, client: ClientContext): Promise<User> {
    const user = await this.profiles.findMain(dto.email);
    if (!user || !(await this.hasOpenProfile(user.id))) {
      // Same response as a missing code, so this can't be used to discover accounts.
      throw new BadRequestException({ code: "CODE_MISSING", message: "There's no active code for this email. Request a new one." });
    }
    if (user.emailVerifiedAt) {
      throw new ConflictException({ code: "ALREADY_VERIFIED", message: "This email is already verified. Log in to continue." });
    }
    await this.verification.consumeCode(user.id, dto.code);
    const verified = await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await this.prisma.user.updateMany({ where: { primaryUserId: user.id }, data: { emailVerifiedAt: verified.emailVerifiedAt } });
    await this.audit(user.organizationId, user.id, "EMAIL_VERIFIED", "User", user.id, client.ipAddress);
    return verified;
  }

  /** Whether the person can use, or is waiting to use, at least one open hospital. */
  async hasOpenProfile(accountId: string) {
    return (await this.profiles.list(accountId)).some((profile) => profile.status !== UserStatus.INACTIVE);
  }

  /** Always answers the same way so it can't be used to discover accounts. */
  async resendVerification(email: string) {
    this.mail.assertConfigured();
    const user = await this.profiles.findMain(email);
    if (user && !user.emailVerifiedAt && user.status !== UserStatus.INACTIVE) {
      await this.verification.sendCode(user);
    }
    return { resendAvailableInSeconds: RESEND_COOLDOWN_SECONDS, expiresInMinutes: CODE_TTL_MINUTES };
  }

  /** Always answers the same way so it can't be used to discover accounts. */
  async forgotPassword(email: string, client: ClientContext) {
    this.mail.assertConfigured();
    const user = await this.profiles.findMain(email);
    if (user && (await this.hasOpenProfile(user.id))) {
      await this.verification.sendPasswordReset(user);
      await this.audit(user.organizationId, user.id, "PASSWORD_RESET_REQUESTED", "User", user.id, client.ipAddress);
    }
    return { sent: true };
  }

  async resetPassword(dto: ResetPasswordDto, client: ClientContext) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
      include: { user: { select: { role: true, emailVerifiedAt: true } } },
    });
    if (!record || record.usedAt || !(await this.hasOpenProfile(record.userId))) {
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
      // A reset ends every existing session in every hospital, including any an attacker may hold.
      await this.profiles.endSessions(await this.profiles.ids(record.userId, transaction), "PASSWORD_RESET", transaction);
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
    // "Your hospital" is checked first: an unknown hospital says so (the spec asks for this message).
    const typed = dto.hospital?.trim() ?? "";
    const hospital = typed ? await this.findHospital(typed) : null;
    if (typed && !hospital) throw new NotFoundException({ code: "HOSPITAL_NOT_FOUND", message: HOSPITAL_NOT_FOUND });
    if (typed.includes("@") && dto.portal === UserRole.ADMIN) {
      throw new BadRequestException({ code: "HOSPITAL_CODE_REQUIRED", message: "Administrators sign in with the hospital code, not the hospital email." });
    }
    const user = await this.profiles.findMain(dto.identifier);
    // An ID nobody has used yet can sign in once with the hospital's starter key.
    if (!user && !dto.identifier.includes("@") && this.firstSignIn) {
      const opened = await this.firstSignIn({ code: dto.identifier.trim().toUpperCase(), key: dto.password, email: dto.email, ipAddress: client.ipAddress });
      // The new account must be in the hospital typed, like every other sign-in.
      if (opened) return this.finishSignIn(opened, client, await this.hospitalToOpen(opened, hospital, dto));
    }
    const now = new Date();
    const locked = Boolean(user?.lockedUntil && user.lockedUntil > now);
    const passwordMatches = await compare(dto.password, user?.passwordHash ?? await dummyHash);
    // Administrators need both their ID and their email. Anyone else can use either one.
    const email = dto.email?.trim().toLowerCase();
    const identityMatches = Boolean(
      user &&
        (!email || email === user.loginEmail) &&
        (user.role !== UserRole.ADMIN || (Boolean(email) && !dto.identifier.includes("@"))),
    );

    if (!user || locked || !passwordMatches || !identityMatches) {
      if (user && !locked) await this.countFailure(user);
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
        `Those sign-in details are incorrect. Administrators need their ID and email. If you just signed up, use your email until your ID is approved. After ${MAX_FAILED_LOGINS} failed attempts, sign-in is paused for ${LOCKOUT_MINUTES} minutes.`,
      );
    }

    // A temporary password (from a purchase) works for 72 hours.
    if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt <= now) {
      throw new ForbiddenException({
        code: "TEMP_PASSWORD_EXPIRED",
        message: "This temporary password has expired (it works for 72 hours). Ask MedSync for a new one.",
      });
    }

    // The messages below appear only after the password is proven, so they reveal nothing to anyone else.
    if (dto.portal && dto.portal !== user.role) {
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_WRONG_PORTAL", "User", user.id, client.ipAddress);
      throw new ForbiddenException({
        code: "WRONG_PORTAL",
        message: `This account can't sign in through the ${ROLE_NAMES[dto.portal]} portal. Use the ${ROLE_NAMES[user.role]} portal instead.`,
        role: user.role,
      });
    }
    return this.finishSignIn(user, client, await this.hospitalToOpen(user, hospital, dto));
  }

  /**
   * The hospital this sign-in opens. The person must belong to the hospital they typed; it is
   * required in the portals, and always for administrators (who must use its code). The Super
   * Admin may leave it empty, or open any hospital.
   */
  async hospitalToOpen(user: User, hospital: { id: string; name: string } | null, dto: Pick<LoginDto, "hospital" | "portal">) {
    if (!hospital) {
      if (user.isSuperAdmin) return undefined;
      if (dto.portal || user.role === UserRole.ADMIN) {
        throw new BadRequestException({ code: "HOSPITAL_REQUIRED", message: user.role === UserRole.ADMIN ? "Enter your hospital code." : "Enter your hospital's email or code." });
      }
      return undefined;
    }
    if (user.role === UserRole.ADMIN && !user.isSuperAdmin && dto.hospital?.includes("@")) {
      throw new BadRequestException({ code: "HOSPITAL_CODE_REQUIRED", message: "Administrators sign in with the hospital code, not the hospital email." });
    }
    if (user.isSuperAdmin) {
      await this.profiles.ensure(this.prisma, user.id, hospital.id, { status: UserStatus.ACTIVE });
      return hospital.id;
    }
    const belongs = (await this.profiles.list(user.id)).some((profile) => profile.organizationId === hospital.id);
    if (!belongs) {
      throw new ForbiddenException({ code: "NOT_IN_HOSPITAL", message: `This account doesn't belong to ${hospital.name}. Check the hospital email or code.` });
    }
    return hospital.id;
  }

  /** The hospital's plan must include this role's portal. The Super Admin can open everything. */
  private async assertPortalInPlan(profile: Pick<User, "organizationId" | "role">, main: Pick<User, "isSuperAdmin">) {
    if (main.isSuperAdmin) return;
    const plan = await entitlementsOf(this.prisma, profile.organizationId);
    if (plan && !plan.portals.includes(profile.role)) {
      throw new ForbiddenException({
        code: "PORTAL_NOT_IN_PLAN",
        message: `This hospital's plan (${plan.planName}) doesn't include the ${ROLE_PORTAL_NAMES[profile.role]} portal. Upgrade your plan to use it.`,
      });
    }
  }

  /**
   * After the person has proven who they are with a password or a one-time code: checks
   * their access, asks for two-step sign-in when it's on, then opens a hospital.
   */
  async finishSignIn(user: User, client: ClientContext, organizationId?: string) {
    // Without email delivery nobody could verify. An administrator's approval, or a private QR code, covers it.
    if (!user.emailVerifiedAt && this.mail.isConfigured()) {
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
      const sent = await this.verification.sendCode(user);
      throw new ForbiddenException({
        code: "EMAIL_NOT_VERIFIED",
        message: sent
          ? "Verify your email address to continue. We've sent a code to your inbox."
          : "Verify your email address to continue. We sent you a code less than a minute ago: check your inbox and Spam folder.",
        email: user.email,
      });
    }
    const profile = await this.openProfile(user.id, organizationId);
    await this.assertPortalInPlan(profile, user);

    if (user.totpEnabledAt) {
      // The session starts only after the authenticator code (completeTwoFactor). Failed
      // attempts aren't cleared yet, so wrong codes keep counting toward the lockout.
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_2FA_CHALLENGED", "User", user.id, client.ipAddress);
      const challenge = await this.jwt.signAsync(
        { sub: user.id, org: user.organizationId, purpose: "2fa", ...(organizationId ? { open: organizationId } : {}) },
        { secret: this.challengeSecret(), expiresIn: "5m" },
      );
      return { twoFactorRequired: true as const, challenge };
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await this.audit(profile.organizationId, profile.id, "AUTH_LOGIN_SUCCEEDED", "User", profile.id, client.ipAddress);
    const session = await this.startSession(profile, client);
    // The Login activity entry and email never stop a sign-in.
    await this.notices?.record(profile, client).catch(() => null);
    return session;
  }

  /** The hospital profile a sign-in opens (in the hospital typed, when there was one), or a clear reason why none can open. */
  private async openProfile(accountId: string, organizationId?: string) {
    const all = await this.profiles.list(accountId);
    const profiles = organizationId ? all.filter((row) => row.organizationId === organizationId) : all;
    const profile = this.profiles.choose(profiles);
    if (profile) return profile;
    const waiting = profiles.find((row) => row.status === UserStatus.PENDING_APPROVAL && !row.deletedAt);
    if (waiting?.changesNote) {
      // The password was just proven, so this short-lived pass lets them edit their sign-up and nothing else.
      const resubmitToken = await this.jwt.signAsync(
        { sub: waiting.id, purpose: "resubmit" },
        { secret: this.resubmitSecret(), expiresIn: "30m" },
      );
      throw new ForbiddenException({
        code: "CHANGES_REQUESTED",
        message: `The Admin asked you to change your sign-up: ${waiting.changesNote}`,
        note: waiting.changesNote,
        role: waiting.role,
        resubmitToken,
      });
    }
    if (waiting) {
      throw new ForbiddenException({ code: "PENDING_APPROVAL", message: "Your account is waiting for Admin approval." });
    }
    const rejected = profiles.find((row) => row.rejectedAt && !row.deletedAt);
    if (rejected && profiles.every((row) => row.status !== UserStatus.ACTIVE)) {
      throw new ForbiddenException({
        code: "SIGN_UP_REJECTED",
        message: rejected.rejectionReason
          ? `Your sign-up was not approved. Reason: ${rejected.rejectionReason}`
          : "Your sign-up was not approved. Contact the hospital if you have questions.",
        reason: rejected.rejectionReason,
      });
    }
    if (profiles.length && profiles.every((row) => row.deletedAt)) {
      throw new ForbiddenException({ code: "ACCOUNT_DELETED", message: "This account was deleted. Contact the hospital." });
    }
    throw new ForbiddenException({ code: "ACCESS_OFF", message: "Your account is suspended. Contact your administrator." });
  }

  private resubmitSecret() {
    return `${this.config.getOrThrow<string>("JWT_ACCESS_SECRET")}:resubmit`;
  }

  /** The waiting sign-up a resubmit pass belongs to. */
  async resubmitUserId(token: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; purpose: string }>(token, { secret: this.resubmitSecret() });
      if (payload.purpose === "resubmit") return payload.sub;
    } catch {
      // Falls through to the same message.
    }
    throw new UnauthorizedException("This page has expired. Log in again to edit your details.");
  }

  /** Counts a wrong password or code toward the sign-in pause. */
  async countFailure(user: { id: string }) {
    // The public demo accounts' password is on the sign-in pages: a pause would only shut everyone else out.
    if (await this.prisma.user.count({ where: { id: user.id, organization: { isPublicDemo: true } } })) return;
    const { failedLoginCount } = await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    if (failedLoginCount >= MAX_FAILED_LOGINS) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60_000) },
      });
    }
  }

  /** Separate from the access-token secret, so a challenge can never be used as a session. */
  private challengeSecret() {
    return `${this.config.getOrThrow<string>("JWT_ACCESS_SECRET")}:2fa-challenge`;
  }

  /** Second step of sign-in: the authenticator or recovery code for a valid challenge. */
  async completeTwoFactor(challenge: string, code: string, client: ClientContext): Promise<IssuedSession> {
    let payload: { sub: string; org: string; purpose: string; open?: string };
    try {
      payload = await this.jwt.verifyAsync(challenge, { secret: this.challengeSecret() });
    } catch {
      throw new UnauthorizedException("This sign-in has expired. Sign in again.");
    }
    if (payload.purpose !== "2fa") throw new UnauthorizedException("Sign in again.");
    const user = await this.prisma.user.findFirst({ where: { id: payload.sub, organizationId: payload.org, primaryUserId: null } });
    if (!user) throw new UnauthorizedException("Sign in again.");
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(`Too many attempts. Sign-in is paused for ${LOCKOUT_MINUTES} minutes.`);
    }
    if (!(await this.twoFactor.check(user, code))) {
      // Wrong codes count toward the same lockout as wrong passwords.
      await this.countFailure(user);
      await this.audit(user.organizationId, user.id, "AUTH_LOGIN_2FA_FAILED", "User", user.id, client.ipAddress);
      throw new UnauthorizedException("That code didn't match. Use the newest code from your authenticator app, or a recovery code.");
    }
    const profile = await this.openProfile(user.id, payload.open);
    await this.assertPortalInPlan(profile, user);
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await this.audit(profile.organizationId, profile.id, "AUTH_LOGIN_SUCCEEDED", "User", profile.id, client.ipAddress);
    const session = await this.startSession(profile, client);
    // The Login activity entry and email never stop a sign-in.
    await this.notices?.record(profile, client).catch(() => null);
    return session;
  }

  /** Moves the signed-in person to their profile in another hospital. The old session ends. */
  async switchHospital(user: AuthenticatedUser, organizationId: string, client: ClientContext): Promise<IssuedSession> {
    if (user.isSuperAdmin) {
      const open = await this.prisma.organization.count({ where: { id: organizationId, status: OrganizationStatus.ACTIVE } });
      if (!open) throw new NotFoundException("That hospital isn't open.");
      await this.profiles.ensure(this.prisma, user.accountId, organizationId, { status: UserStatus.ACTIVE });
    }
    const target = (await this.profiles.list(user.accountId)).find(
      (profile) => profile.organizationId === organizationId && profile.status === UserStatus.ACTIVE,
    );
    if (!target) throw new ForbiddenException("You don't have access to that hospital.");
    const session = await this.startSession(target, client);
    await this.prisma.session.updateMany({
      where: { id: user.sessionId, userId: user.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "SWITCHED_HOSPITAL" },
    });
    await this.audit(target.organizationId, target.id, "HOSPITAL_SWITCHED", "User", target.id, client.ipAddress);
    return session;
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
        organization: { select: { name: true, slug: true, timezone: true, requireTwoFactor: true, idleTimeoutMinutes: true, accountType: true, currency: true, pkrPerUsd: true, pkrRateAt: true, pkrRateSource: true, joinCode: true, hospitalEmail: true, whatsappNumber: true } },
        patientProfile: { select: { id: true } },
        providerProfile: { select: { id: true, specialty: true } },
        memberCode: true,
        totpEnabledAt: true,
        mustChangePassword: true,
        primaryUser: { select: { totpEnabledAt: true, mustChangePassword: true, loginEmail: true, tempPasswordExpiresAt: true } },
        loginEmail: true,
        tempPasswordExpiresAt: true,
      },
    });
    if (!record) throw new NotFoundException("Account not found.");
    const [profiles, plan, entitlements] = await Promise.all([this.profiles.list(user.accountId), planOf(this.prisma, user), entitlementsOf(this.prisma, user.organizationId)]);

    const { avatarKey, patientProfile, providerProfile, preferences, totpEnabledAt: ownTotp, primaryUser, organization, mustChangePassword: ownMust, loginEmail: ownLogin, tempPasswordExpiresAt: ownTemp, ...profile } = record;
    // The first administrator of a bought hospital also confirms its name, email and code.
    const confirmHospital = Boolean(primaryUser ? primaryUser.tempPasswordExpiresAt : ownTemp) && user.permissions.includes("organization.manage");
    const totpEnabledAt = primaryUser ? primaryUser.totpEnabledAt : ownTotp;
    const mustChangePassword = primaryUser ? primaryUser.mustChangePassword : ownMust;
    // An account made from an ID without an email has a stand-in address until the person adds theirs.
    const needsEmail = isStandInEmail((primaryUser ? primaryUser.loginEmail : ownLogin) ?? record.email);
    const { requireTwoFactor, ...organizationInfo } = organization;
    return {
      ...profile,
      organization: { ...organizationInfo, pkrPerUsd: organizationInfo.pkrPerUsd?.toString() ?? null },
      isSuperAdmin: user.isSuperAdmin,
      firstSignIn: mustChangePassword ? { needsEmail, confirmHospital } : null,
      entitlements: entitlements && { planName: entitlements.planName, portals: entitlements.portals, features: entitlements.features, limits: entitlements.limits },
      plan,
      hospitals: profiles
        .filter((row) => row.status === UserStatus.ACTIVE)
        .map((row) => ({ id: row.organizationId, name: row.organization.name, accountType: row.organization.accountType })),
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

  async startSession(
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
