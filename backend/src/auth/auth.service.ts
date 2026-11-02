import {
  BadRequestException,
  ConflictException,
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
import { AuthenticatedUser } from "./auth.types";
import { createOpaqueToken, hashToken } from "./tokens";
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

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationService,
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

  async registerPatient(dto: RegisterPatientDto, client: ClientContext) {
    const dateOfBirth = new Date(dto.dateOfBirth);
    if (Number.isNaN(dateOfBirth.getTime()) || dateOfBirth > new Date()) {
      throw new BadRequestException("Date of birth must be a valid date in the past.");
    }

    const organization = await this.prisma.organization.findFirst({
      where: {
        slug: dto.practiceCode.trim().toLowerCase(),
        status: OrganizationStatus.ACTIVE,
        allowPatientSelfRegistration: true,
      },
      select: { id: true },
    });
    if (!organization) {
      throw new BadRequestException(
        "That practice code was not recognized, or the practice is not accepting online registration."
      );
    }

    const email = dto.email.trim().toLowerCase();
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);

    // Self-registration always creates a new patient profile. It never links to an
    // existing chart by matching name or date of birth; staff link records through
    // a portal invitation instead, so nobody can claim another person's records.
    try {
      const user = await this.prisma.$transaction(async (transaction) => {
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
        return { ...created, patientId: patient.id };
      });

      // Front-desk staff review self-registered charts (insurance, duplicates).
      await this.notifications.notifyRoles(
        organization.id,
        [UserRole.ADMIN, UserRole.RECEPTIONIST],
        {
          type: "PATIENT_SELF_REGISTERED",
          title: "New patient registered online",
          body: `${user.firstName} ${user.lastName} created a portal account. Review their details and insurance.`,
          link: `/dashboard/patients/${user.patientId}`,
        },
      );

      return this.startSession(user, client);
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException("An account with this email already exists. Sign in instead.");
      }
      throw error;
    }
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

    const allowed =
      user && !locked && passwordMatches &&
      user.status === UserStatus.ACTIVE &&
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
        organization: { select: { name: true, slug: true, timezone: true } },
        patientProfile: { select: { id: true } },
        providerProfile: { select: { id: true, specialty: true } },
      },
    });
    if (!record) throw new NotFoundException("Account not found.");

    const { avatarKey, patientProfile, providerProfile, preferences, ...profile } = record;
    return {
      ...profile,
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
