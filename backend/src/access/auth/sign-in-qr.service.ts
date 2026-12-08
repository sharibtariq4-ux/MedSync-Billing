// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: Sign-in QR codes for every portal.
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole, UserStatus } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { toDataURL } from "qrcode";
import { entitlementsOf } from "../../platform/common/entitlements";
import { publicAppUrl } from "../../platform/common/public-url";
import { MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { AuthService, ClientContext } from "./auth.service";
import { AuthenticatedUser } from "./auth.types";
import { Permission } from "./permissions";
import { ProfilesService } from "./profiles.service";

/** How long a sign-in QR code works, in minutes. Short by default; a day at most. */
export const QR_LIFETIMES = [15, 60, 1440] as const;
export type QrLifetime = (typeof QR_LIFETIMES)[number];

const ROLE_NAMES: Record<UserRole, string> = { ADMIN: "Admin", DOCTOR: "Doctor", RECEPTIONIST: "Receptionist", BILLING_SPECIALIST: "Biller", PATIENT: "Patient" };
const PORTALS: Record<UserRole, string> = { ADMIN: "admin", DOCTOR: "doctor", RECEPTIONIST: "receptionist", BILLING_SPECIALIST: "billing", PATIENT: "patient" };

/** One answer for every unusable code, so nobody can tell expired, used, revoked or made-up apart. */
const NOT_VALID = "This QR code can't be used. It may have expired, been used already, or been replaced. Ask for a new one, or sign in with your password.";

const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/**
 * Sign-in QR codes for every portal. Each code is a random, single-use token for one person in one
 * hospital and role, valid for minutes (a day at most). Only its hash is stored. Signing in with
 * one goes through the normal sign-in (finishSignIn): account status, approval, the hospital's
 * plan, two-step verification, the audit log and the sign-in notices all still apply.
 */
@Injectable()
export class SignInQrService {
  private readonly logger = new Logger(SignInQrService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  /** QR codes are part of the hospital plan's "QR codes" feature. */
  private async assertPlan(actor: AuthenticatedUser) {
    if (actor.isSuperAdmin) return;
    const plan = await entitlementsOf(this.prisma, actor.organizationId);
    if (plan && !plan.features.includes("QR_CODES")) {
      throw new ForbiddenException({ code: "FEATURE_LOCKED", message: `QR codes aren't in your plan (${plan.planName}). Upgrade your plan to use them.`, feature: "QR_CODES" });
    }
  }

  /**
   * Whose QR code the actor may manage, in the actor's current hospital:
   * their own (any portal), or, for a hospital administrator, any doctor, receptionist, biller or
   * patient of the hospital. Another administrator's only for the Super Admin. Never a Super Admin's.
   */
  private async target(actor: AuthenticatedUser, userId?: string) {
    const self = !userId || userId === actor.id || userId === actor.accountId;
    const profile = await this.prisma.user.findFirst({
      where: self ? { id: actor.id } : { organizationId: actor.organizationId, OR: [{ id: userId }, { primaryUserId: userId }], deletedAt: null },
      include: { organization: { select: { name: true, joinCode: true, accountType: true } } },
    });
    if (!profile) throw new NotFoundException("That person isn't in this hospital.");
    const main = profile.primaryUserId ? await this.prisma.user.findUniqueOrThrow({ where: { id: profile.primaryUserId } }) : profile;
    if (main.isSuperAdmin) throw new ForbiddenException("The Super Admin signs in with their password. QR codes aren't available for this account.");
    if (profile.organization.accountType === "PLATFORM") throw new BadRequestException("QR codes are for hospital accounts.");
    if (!self) {
      if (!actor.permissions.includes(Permission.UsersManage)) throw new ForbiddenException("Only the hospital's administrator can make QR codes for other people.");
      if (profile.role === UserRole.ADMIN && !actor.isSuperAdmin) throw new ForbiddenException("Administrators make their own sign-in QR code.");
    }
    return { profile, main, self };
  }

  /** The person's QR codes, newest first (never the token). */
  async list(actor: AuthenticatedUser, userId?: string) {
    await this.assertPlan(actor);
    const { profile, main } = await this.target(actor, userId);
    const rows = await this.prisma.signInQr.findMany({
      where: { organizationId: profile.organizationId, userId: main.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    const now = new Date();
    return {
      person: { id: profile.id, name: [profile.firstName, profile.lastName].filter(Boolean).join(" "), role: profile.role, memberCode: profile.memberCode, hospital: profile.organization.name },
      lifetimes: QR_LIFETIMES,
      codes: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        status: row.usedAt ? "USED" : row.revokedAt ? "REVOKED" : row.expiresAt <= now ? "EXPIRED" : "ACTIVE",
        usedAt: row.usedAt,
        revokedAt: row.revokedAt,
      })),
    };
  }

  /**
   * A new QR code; any code the person still had in this hospital stops working (so "regenerate"
   * is the same step). The token is returned once, inside the link and the picture, and never saved.
   */
  async create(actor: AuthenticatedUser, input: { userId?: string; minutes?: number }, ipAddress?: string) {
    await this.assertPlan(actor);
    const minutes = (QR_LIFETIMES as readonly number[]).includes(input.minutes ?? 15) ? (input.minutes ?? 15) : null;
    if (!minutes) throw new BadRequestException("Choose 15 minutes, 1 hour or 24 hours.");
    const { profile, main } = await this.target(actor, input.userId);
    if (profile.status !== UserStatus.ACTIVE) throw new BadRequestException("This account isn't active, so it can't sign in with a QR code.");
    if (main.mustChangePassword) throw new BadRequestException("This person must first sign in with their temporary password and choose their own.");

    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + minutes * 60_000);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.signInQr.updateMany({
        where: { organizationId: profile.organizationId, userId: main.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      const created = await tx.signInQr.create({
        data: { organizationId: profile.organizationId, userId: main.id, role: profile.role, tokenHash: hashToken(token), createdById: actor.accountId, expiresAt },
      });
      await tx.auditEvent.create({
        data: { organizationId: profile.organizationId, actorUserId: actor.id, action: "SIGN_IN_QR_CREATED", entityType: "User", entityId: profile.id, ipAddress, details: { qrId: created.id, role: profile.role, minutes } },
      });
      return created;
    });
    // After "#": browsers never send it to a server, so it stays out of request logs and analytics.
    const link = `${publicAppUrl(this.config)}/qr-login#${token}`;
    return {
      id: row.id,
      expiresAt,
      link,
      image: await toDataURL(link, { errorCorrectionLevel: "M", margin: 2, width: 320 }),
      portal: PORTALS[profile.role],
      person: { name: [profile.firstName, profile.lastName].filter(Boolean).join(" "), role: profile.role, memberCode: profile.memberCode, hospital: profile.organization.name },
    };
  }

  /** Stops one code, or (without an id) every live code the person has in this hospital. */
  async revoke(actor: AuthenticatedUser, input: { userId?: string; qrId?: string }, ipAddress?: string) {
    await this.assertPlan(actor);
    const { profile, main } = await this.target(actor, input.userId);
    const now = new Date();
    const result = await this.prisma.signInQr.updateMany({
      where: { organizationId: profile.organizationId, userId: main.id, usedAt: null, revokedAt: null, ...(input.qrId ? { id: input.qrId } : {}) },
      data: { revokedAt: now },
    });
    await this.prisma.auditEvent.create({
      data: { organizationId: profile.organizationId, actorUserId: actor.id, action: "SIGN_IN_QR_REVOKED", entityType: "User", entityId: profile.id, ipAddress, details: { count: result.count, ...(input.qrId ? { qrId: input.qrId } : {}) } },
    });
    return { revoked: result.count };
  }

  /** A usable code's row, or the one "can't be used" answer. */
  private async usable(token: string) {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new UnauthorizedException({ code: "QR_NOT_VALID", message: NOT_VALID });
    const row = await this.prisma.signInQr.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { organization: { select: { name: true, status: true } }, user: { select: { firstName: true, lastName: true } } },
    });
    if (!row || row.usedAt || row.revokedAt || row.expiresAt <= new Date() || row.organization.status !== "ACTIVE") {
      if (row) await this.audit(row.organizationId, row.userId, "SIGN_IN_QR_REFUSED", row.id, row.usedAt ? "used" : row.revokedAt ? "revoked" : row.expiresAt <= new Date() ? "expired" : "hospital closed");
      throw new UnauthorizedException({ code: "QR_NOT_VALID", message: NOT_VALID });
    }
    return row;
  }

  /** What the code would open, shown before signing in. Does not use the code up. */
  async preview(token: string) {
    const row = await this.usable(token);
    return {
      name: [row.user.firstName, row.user.lastName?.slice(0, 1) ? `${row.user.lastName.slice(0, 1)}.` : ""].filter(Boolean).join(" "),
      role: row.role,
      roleName: ROLE_NAMES[row.role],
      portal: PORTALS[row.role],
      hospital: row.organization.name,
      expiresAt: row.expiresAt,
    };
  }

  /**
   * Signs in with the code: checks it, uses it up (only once, even if two phones try at the same
   * moment), then finishes the sign-in exactly like a password would.
   */
  async signIn(token: string, client: ClientContext) {
    const row = await this.usable(token);
    const main = await this.prisma.user.findUniqueOrThrow({ where: { id: row.userId } });
    // Checks that would make the sign-in fail are done before the code is used up, so a person
    // who still has to verify or be approved can try again with the same code afterwards.
    if (main.lockedUntil && main.lockedUntil > new Date()) throw new UnauthorizedException({ code: "LOCKED", message: "Sign-in is paused after too many attempts. Try again in a few minutes." });
    if (main.mustChangePassword) throw new ForbiddenException({ code: "PASSWORD_CHANGE_REQUIRED", message: "Sign in with your temporary password first and choose your own." });
    if (!main.emailVerifiedAt && this.mail.isConfigured()) {
      throw new ForbiddenException({ code: "QR_EMAIL_NOT_VERIFIED", message: "Verify your email first: sign in once with your password and enter the code we email you. Then the QR code works." });
    }
    const profile = (await this.profiles.list(main.id)).find((candidate) => candidate.organizationId === row.organizationId && !candidate.deletedAt);
    if (!profile || profile.status !== UserStatus.ACTIVE) {
      await this.audit(row.organizationId, main.id, "SIGN_IN_QR_REFUSED", row.id, "account not active");
      throw new ForbiddenException({ code: "ACCESS_OFF", message: "This account can't sign in right now. Contact your administrator." });
    }
    if (profile.role !== row.role) {
      // The person's role changed since the code was made: it's for a portal they no longer have.
      await this.prisma.signInQr.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
      await this.audit(row.organizationId, main.id, "SIGN_IN_QR_REFUSED", row.id, "role changed");
      throw new UnauthorizedException({ code: "QR_NOT_VALID", message: NOT_VALID });
    }
    const claimed = await this.prisma.signInQr.updateMany({
      where: { id: row.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (!claimed.count) throw new UnauthorizedException({ code: "QR_NOT_VALID", message: NOT_VALID });
    await this.audit(row.organizationId, main.id, "SIGN_IN_QR_USED", row.id, null, client.ipAddress);
    return this.auth.finishSignIn(main, client, row.organizationId);
  }

  private async audit(organizationId: string, userId: string, action: string, qrId: string, reason: string | null, ipAddress?: string) {
    await this.prisma.auditEvent
      .create({ data: { organizationId, actorUserId: null, action, entityType: "User", entityId: userId, ipAddress, details: { qrId, ...(reason ? { reason } : {}) } } })
      .catch((error: unknown) => this.logger.warn(`QR audit entry not saved: ${error instanceof Error ? error.message : error}`));
  }
}
