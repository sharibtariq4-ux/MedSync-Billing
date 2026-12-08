// API › Access › me · business logic (service) · used by: all portals (own profile and settings)
// What it does: The signed-in user's own profile, preferences, sessions and password.
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { AuthenticatedUser } from "../auth/auth.types";
import { Permission } from "../auth/permissions";
import { ProfilesService } from "../auth/profiles.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { AvatarStorage, avatarUrlFor } from "./avatar.storage";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { UpdatePreferencesDto } from "./dto/update-preferences.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { isValidTimeZone, mergePreferences, resolvePreferences } from "./preferences";

const BCRYPT_ROUNDS = 12;

function clean(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly avatars: AvatarStorage,
    private readonly notifications: NotificationService,
    private readonly profiles: ProfilesService,
  ) {}

  async profile(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: user.organizationId },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        phone: true,
        jobTitle: true,
        avatarKey: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
        organization: { select: { name: true, slug: true, timezone: true } },
        patientProfile: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            dateOfBirth: true,
            sex: true,
            email: true,
            phone: true,
            address: true,
            city: true,
            region: true,
            postalCode: true,
            emergencyContactName: true,
            emergencyContactRelationship: true,
            emergencyContactPhone: true,
            allergies: true,
            medications: true,
            medicalHistory: true,
            policies: {
              orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
              select: {
                id: true,
                payerName: true,
                planName: true,
                memberId: true,
                groupNumber: true,
                policyHolder: true,
                relationship: true,
                effectiveFrom: true,
                effectiveTo: true,
                isPrimary: true,
                eligibilityStatus: true,
                eligibilityChecks: {
                  orderBy: { checkedAt: "desc" },
                  take: 1,
                  select: { checkedAt: true, status: true, source: true },
                },
              },
            },
          },
        },
        providerProfile: {
          select: {
            id: true,
            fullName: true,
            npi: true,
            specialty: true,
            qualifications: true,
            licenseNumber: true,
            licenseState: true,
            licenseVerification: true,
            availability: true,
          },
        },
      },
    });
    if (!record) throw new NotFoundException("Account not found.");

    const { avatarKey, patientProfile, providerProfile, ...account } = record;
    return {
      account: { ...account, avatarUrl: avatarUrlFor(record.id, avatarKey) },
      permissions: user.permissions,
      patient: patientProfile,
      provider: providerProfile,
    };
  }

  async updateProfile(dto: UpdateProfileDto, user: AuthenticatedUser, ipAddress?: string) {
    if (dto.jobTitle !== undefined && user.role === UserRole.PATIENT) {
      throw new ForbiddenException("Patients do not have a job title.");
    }
    if (dto.patient && user.role !== UserRole.PATIENT) {
      throw new ForbiddenException("Only patients can update patient contact details here.");
    }
    if (dto.provider && user.role !== UserRole.DOCTOR) {
      throw new ForbiddenException("Only doctors can update professional details.");
    }

    const changed: string[] = [];
    await this.prisma.$transaction(async (transaction) => {
      const userData: Prisma.UserUpdateManyMutationInput = {};
      if (dto.firstName !== undefined) userData.firstName = dto.firstName.trim();
      if (dto.lastName !== undefined) userData.lastName = dto.lastName.trim();
      if (dto.phone !== undefined) userData.phone = clean(dto.phone);
      if (dto.jobTitle !== undefined) userData.jobTitle = clean(dto.jobTitle);
      if (Object.keys(userData).length) {
        // The person's name, phone and job title are the same in every hospital.
        await transaction.user.updateMany({
          where: { id: { in: await this.profiles.ids(user.accountId, transaction) } },
          data: userData,
        });
        changed.push(...Object.keys(userData));
      }

      if (dto.patient) {
        const data = Object.fromEntries(
          Object.entries(dto.patient).map(([key, value]) => [key, clean(value as string | undefined)]),
        );
        const updated = await transaction.patient.updateMany({
          where: { userId: user.id, organizationId: user.organizationId },
          data,
        });
        if (updated.count !== 1) throw new NotFoundException("No patient chart is linked to your account yet.");
        changed.push(...Object.keys(data).map((key) => `patient.${key}`));
      }

      if (dto.provider) {
        const provider = await transaction.provider.findFirst({
          where: { userId: user.id, organizationId: user.organizationId },
          select: { id: true, licenseNumber: true, licenseState: true },
        });
        if (!provider) {
          throw new NotFoundException("Your account isn't linked to a provider record yet. Ask your administrator.");
        }

        const data: Prisma.ProviderUpdateInput = {};
        if (dto.provider.specialty !== undefined) data.specialty = dto.provider.specialty.trim();
        if (dto.provider.qualifications !== undefined) data.qualifications = clean(dto.provider.qualifications);
        const licenseNumber = clean(dto.provider.licenseNumber);
        const licenseState = clean(dto.provider.licenseState);
        if (licenseNumber !== undefined) data.licenseNumber = licenseNumber;
        if (licenseState !== undefined) data.licenseState = licenseState;
        const licenseChanged =
          (licenseNumber !== undefined && licenseNumber !== provider.licenseNumber) ||
          (licenseState !== undefined && licenseState !== provider.licenseState);
        // A self-reported change is never verified; an administrator must re-verify it.
        if (licenseChanged) data.licenseVerification = "NOT_VERIFIED";

        await transaction.provider.update({ where: { id: provider.id }, data });
        changed.push(...Object.keys(data).map((key) => `provider.${key}`));
      }

      if (changed.length) {
        await transaction.auditEvent.create({
          data: {
            organizationId: user.organizationId,
            actorUserId: user.id,
            action: "PROFILE_UPDATED",
            entityType: "User",
            entityId: user.id,
            // Field names only; values may be PHI.
            details: { fields: changed },
            ipAddress,
          },
        });
      }
    });

    return this.profile(user);
  }

  async setAvatar(file: Express.Multer.File | undefined, user: AuthenticatedUser, ipAddress?: string) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose a picture to upload.");

    const key = await this.avatars.save(user.organizationId, user.id, file.buffer);
    const previous = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: user.organizationId },
      select: { avatarKey: true },
    });
    await this.prisma.user.updateMany({
      where: { id: { in: await this.profiles.ids(user.accountId) } },
      data: { avatarKey: key },
    });
    await this.avatars.remove(previous?.avatarKey ?? null);
    await this.audit(user, "AVATAR_UPDATED", ipAddress);
    return { avatarUrl: avatarUrlFor(user.id, key) };
  }

  async removeAvatar(user: AuthenticatedUser, ipAddress?: string) {
    const previous = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: user.organizationId },
      select: { avatarKey: true },
    });
    if (!previous?.avatarKey) return { avatarUrl: null };

    await this.prisma.user.updateMany({
      where: { id: { in: await this.profiles.ids(user.accountId) } },
      data: { avatarKey: null },
    });
    await this.avatars.remove(previous.avatarKey);
    await this.audit(user, "AVATAR_REMOVED", ipAddress);
    return { avatarUrl: null };
  }

  /**
   * Same-organization only. Patient pictures are visible to the patient and to
   * staff who can read patients; staff pictures are visible to the organization.
   */
  async readAvatar(targetUserId: string, user: AuthenticatedUser): Promise<Buffer> {
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, organizationId: user.organizationId },
      select: { id: true, role: true, avatarKey: true },
    });
    if (!target?.avatarKey) throw new NotFoundException("No profile picture.");

    const allowed =
      target.id === user.id ||
      target.role !== UserRole.PATIENT ||
      user.permissions.includes(Permission.PatientsRead);
    if (!allowed) throw new NotFoundException("No profile picture.");

    try {
      return await this.avatars.read(target.avatarKey);
    } catch {
      throw new NotFoundException("No profile picture.");
    }
  }

  async changePassword(dto: ChangePasswordDto, user: AuthenticatedUser, ipAddress?: string) {
    const record = await this.prisma.user.findFirst({
      where: { id: user.accountId },
      select: { passwordHash: true, email: true },
    });
    if (!record) throw new NotFoundException("Account not found.");

    if (!(await compare(dto.currentPassword, record.passwordHash))) {
      await this.audit(user, "PASSWORD_CHANGE_FAILED", ipAddress);
      throw new UnauthorizedException("Your current password is incorrect.");
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException("Choose a new password that is different from your current one.");
    }
    if (dto.newPassword.toLowerCase().includes(record.email.split("@")[0].toLowerCase())) {
      throw new BadRequestException("Your password must not contain your email name.");
    }

    const passwordHash = await hash(dto.newPassword, BCRYPT_ROUNDS);
    const now = new Date();
    const everyProfile = await this.profiles.ids(user.accountId);
    const revoked = await this.prisma.$transaction(async (transaction) => {
      await transaction.user.updateMany({
        where: { id: user.accountId },
        data: { passwordHash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null },
      });
      // Every other device must sign in again with the new password.
      const result = await transaction.session.updateMany({
        where: { userId: { in: everyProfile }, revokedAt: null, id: { not: user.sessionId } },
        data: { revokedAt: now, revokedReason: "PASSWORD_CHANGED" },
      });
      await transaction.auditEvent.create({
        data: {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "PASSWORD_CHANGED",
          entityType: "User",
          entityId: user.id,
          details: { otherSessionsRevoked: result.count },
          ipAddress,
        },
      });
      return result.count;
    });

    await this.notifications.notifyUser(user.organizationId, user.id, {
      type: "PASSWORD_CHANGED",
      title: "Your password was changed",
      body: revoked
        ? `You were signed out on ${revoked} other ${revoked === 1 ? "device" : "devices"}. If this wasn't you, contact your administrator now.`
        : "If this wasn't you, contact your administrator now.",
      link: "/dashboard/settings/security",
    });
    return { success: true, otherSessionsRevoked: revoked };
  }

  async sessions(user: AuthenticatedUser) {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId: { in: await this.profiles.ids(user.accountId) },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, createdAt: true, lastUsedAt: true, ipAddress: true, userAgent: true, expiresAt: true },
      orderBy: { lastUsedAt: "desc" },
    });
    return sessions.map((session) => ({ ...session, current: session.id === user.sessionId }));
  }

  async revokeSession(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const result = await this.prisma.session.updateMany({
      where: { id, userId: { in: await this.profiles.ids(user.accountId) }, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "REVOKED_BY_USER" },
    });
    if (result.count !== 1) throw new NotFoundException("Session not found.");
    await this.audit(user, "SESSION_REVOKED", ipAddress, { sessionId: id });
    return { success: true, current: id === user.sessionId };
  }

  async revokeOtherSessions(user: AuthenticatedUser, ipAddress?: string) {
    const result = await this.prisma.session.updateMany({
      where: { userId: { in: await this.profiles.ids(user.accountId) }, revokedAt: null, id: { not: user.sessionId } },
      data: { revokedAt: new Date(), revokedReason: "REVOKED_BY_USER" },
    });
    await this.audit(user, "OTHER_SESSIONS_REVOKED", ipAddress, { count: result.count });
    return { revoked: result.count };
  }

  async preferences(user: AuthenticatedUser) {
    const record = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: user.organizationId },
      select: { preferences: true },
    });
    return resolvePreferences(record?.preferences);
  }

  async updatePreferences(dto: UpdatePreferencesDto, user: AuthenticatedUser) {
    const timeZone = dto.general?.timeZone;
    if (typeof timeZone === "string" && !isValidTimeZone(timeZone)) {
      throw new BadRequestException("Choose a valid time zone.");
    }

    const current = await this.preferences(user);
    const next = mergePreferences(current, dto);
    await this.prisma.user.updateMany({
      where: { id: user.id, organizationId: user.organizationId },
      data: { preferences: next as unknown as Prisma.InputJsonValue },
    });
    return next;
  }

  private async audit(
    user: AuthenticatedUser,
    action: string,
    ipAddress?: string,
    details?: Prisma.InputJsonValue,
  ) {
    await this.prisma.auditEvent.create({
      data: {
        organizationId: user.organizationId,
        actorUserId: user.id,
        action,
        entityType: "User",
        entityId: user.id,
        details,
        ipAddress,
      },
    });
  }
}
