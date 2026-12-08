// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: Two-step sign-in with an authenticator app (TOTP).
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole, UserStatus } from "@prisma/client";
import { compare } from "bcryptjs";
import { toDataURL } from "qrcode";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { AuthenticatedUser } from "./auth.types";
import { ProfilesService } from "./profiles.service";
import {
  decryptSecret,
  encryptSecret,
  hashRecoveryCode,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
  verifyCode,
} from "./totp";

type TwoFactorUser = {
  id: string;
  totpSecret: string | null;
  totpLastStep: number | null;
  totpRecoveryHashes: string[];
};

/**
 * Two-step sign-in with an authenticator app (TOTP). The secret is encrypted with a
 * key derived from the server secret; recovery codes are single-use and stored as
 * HMACs. Organizations can require it for staff.
 */
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
  ) {}

  private get serverSecret() {
    return this.config.getOrThrow<string>("JWT_ACCESS_SECRET");
  }

  async status(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirstOrThrow({
      where: { id: user.accountId },
      select: { totpEnabledAt: true, totpRecoveryHashes: true },
    });
    return {
      enabled: Boolean(record.totpEnabledAt),
      enabledAt: record.totpEnabledAt,
      recoveryCodesLeft: record.totpRecoveryHashes.length,
      required: await this.isRequired(user),
    };
  }

  /** Two-step sign-in is for the whole person, so it's required if any of their hospitals requires it. */
  private async isRequired(user: AuthenticatedUser) {
    if (user.role === UserRole.PATIENT) return false;
    return (await this.prisma.user.count({
      where: {
        OR: [{ id: user.accountId }, { primaryUserId: user.accountId }],
        status: UserStatus.ACTIVE,
        organization: { requireTwoFactor: true },
      },
    })) > 0;
  }

  async beginSetup(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirstOrThrow({
      where: { id: user.accountId },
      select: { email: true, totpEnabledAt: true, organization: { select: { name: true } } },
    });
    if (record.totpEnabledAt) throw new ConflictException("Two-step sign-in is already on. Turn it off first to set up a new device.");
    const secret = newSecret();
    await this.prisma.user.update({ where: { id: user.accountId }, data: { totpPendingSecret: encryptSecret(secret, this.serverSecret) } });
    const uri = otpauthUri(secret, record.email, `MedSync (${record.organization.name})`);
    return { secret, otpauthUri: uri, qrDataUrl: await toDataURL(uri, { margin: 1, width: 240 }) };
  }

  async enable(user: AuthenticatedUser, code: string, ipAddress?: string) {
    const record = await this.prisma.user.findFirstOrThrow({
      where: { id: user.accountId },
      select: { totpPendingSecret: true, totpEnabledAt: true },
    });
    if (record.totpEnabledAt) throw new ConflictException("Two-step sign-in is already on.");
    if (!record.totpPendingSecret) throw new BadRequestException("Start the setup again.");
    const secret = decryptSecret(record.totpPendingSecret, this.serverSecret);
    const step = verifyCode(secret, code, null);
    if (step === null) throw new BadRequestException("That code didn't match. Check your phone's time is set automatically, then try the newest code.");
    const recoveryCodes = newRecoveryCodes();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.accountId },
        data: {
          totpSecret: record.totpPendingSecret,
          totpPendingSecret: null,
          totpEnabledAt: new Date(),
          totpLastStep: step,
          totpRecoveryHashes: recoveryCodes.map((value) => hashRecoveryCode(value, this.serverSecret)),
        },
      });
      await tx.auditEvent.create({
        data: { organizationId: user.organizationId, actorUserId: user.id, action: "AUTH_2FA_ENABLED", entityType: "User", entityId: user.id, ipAddress },
      });
    });
    return { recoveryCodes };
  }

  async disable(user: AuthenticatedUser, password: string, code: string, ipAddress?: string) {
    const record = await this.prisma.user.findFirstOrThrow({
      where: { id: user.accountId },
      select: { id: true, passwordHash: true, totpSecret: true, totpLastStep: true, totpRecoveryHashes: true },
    });
    if (!record.totpSecret) throw new BadRequestException("Two-step sign-in is already off.");
    if (await this.isRequired(user)) {
      throw new ForbiddenException("Your organization requires two-step sign-in. To move to a new phone, set it up again from a recovery code, or ask an administrator to reset it.");
    }
    if (!(await compare(password, record.passwordHash))) throw new BadRequestException("Your password is incorrect.");
    if (!(await this.check(record, code))) throw new BadRequestException("That code didn't match.");
    await this.clear(user.accountId, user.organizationId, user.id, "AUTH_2FA_DISABLED", ipAddress);
    return this.status(user);
  }

  async regenerateRecoveryCodes(user: AuthenticatedUser, code: string, ipAddress?: string) {
    const record = await this.prisma.user.findFirstOrThrow({
      where: { id: user.accountId },
      select: { id: true, totpSecret: true, totpLastStep: true, totpRecoveryHashes: true },
    });
    if (!record.totpSecret) throw new BadRequestException("Turn on two-step sign-in first.");
    if (!(await this.check(record, code, { allowRecovery: false }))) throw new BadRequestException("That code didn't match.");
    const recoveryCodes = newRecoveryCodes();
    await this.prisma.user.update({ where: { id: user.accountId }, data: { totpRecoveryHashes: recoveryCodes.map((value) => hashRecoveryCode(value, this.serverSecret)) } });
    await this.prisma.auditEvent.create({
      data: { organizationId: user.organizationId, actorUserId: user.id, action: "AUTH_2FA_RECOVERY_REGENERATED", entityType: "User", entityId: user.id, ipAddress },
    });
    return { recoveryCodes };
  }

  /** An administrator turns it off for someone who lost their phone and codes. */
  async adminReset(targetUserId: string, admin: AuthenticatedUser, ipAddress?: string) {
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, organizationId: admin.organizationId },
      select: { id: true, primaryUserId: true, isSuperAdmin: true, _count: { select: { hospitalProfiles: true } } },
    });
    if (!target) throw new NotFoundException("User not found.");
    // This changes how the person signs in to every hospital, so one hospital can't do it alone.
    if (!admin.isSuperAdmin && (target.primaryUserId || target.isSuperAdmin || target._count.hospitalProfiles)) {
      throw new ForbiddenException("This person uses more than one hospital, so only the Super Admin can reset their two-step sign-in.");
    }
    const accountId = target.primaryUserId ?? target.id;
    await this.clear(accountId, admin.organizationId, admin.id, "AUTH_2FA_RESET_BY_ADMIN", ipAddress);
    // Their sessions end in every hospital, so whoever had the device can't stay signed in.
    await this.profiles.endSessions(await this.profiles.ids(accountId), "TWO_FACTOR_RESET");
    return { reset: true };
  }

  /**
   * Checks a 6-digit app code (once per time step) or a single-use recovery code.
   * Records the step or consumes the recovery code on success.
   */
  async check(user: TwoFactorUser, code: string, { allowRecovery = true } = {}): Promise<boolean> {
    if (!user.totpSecret) return false;
    const trimmed = code.trim();
    if (/^\d{6}$/.test(trimmed.replace(/\s/g, ""))) {
      const step = verifyCode(decryptSecret(user.totpSecret, this.serverSecret), trimmed, user.totpLastStep);
      if (step === null) return false;
      // Conditional on the last step we read, so the same code can't be used twice concurrently.
      const updated = await this.prisma.user.updateMany({
        where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step },
      });
      return updated.count === 1;
    }
    if (!allowRecovery) return false;
    const hash = hashRecoveryCode(trimmed, this.serverSecret);
    if (!user.totpRecoveryHashes.includes(hash)) return false;
    const remaining = user.totpRecoveryHashes.filter((value) => value !== hash);
    const updated = await this.prisma.user.updateMany({
      where: { id: user.id, totpRecoveryHashes: { has: hash } },
      data: { totpRecoveryHashes: remaining },
    });
    return updated.count === 1;
  }

  private async clear(userId: string, organizationId: string, actorId: string, action: string, ipAddress?: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryHashes: [] },
      });
      await tx.auditEvent.create({ data: { organizationId, actorUserId: actorId, action, entityType: "User", entityId: userId, ipAddress } });
    });
  }
}
