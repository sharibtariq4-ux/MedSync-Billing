// API › Access › users · business logic (service) · used by: Admin › User Management
// What it does: Staff accounts in a hospital: list, change role, turn access on or off.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { recordAudit } from "../../platform/common/audit";
import { avatarUrlFor } from "../me/avatar.storage";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { ListUsersDto, UpdateUserDto } from "./dto/update-user.dto";

const userSelect = {
  id: true,
  memberCode: true,
  email: true,
  role: true,
  status: true,
  firstName: true,
  lastName: true,
  jobTitle: true,
  avatarKey: true,
  lastLoginAt: true,
  lockedUntil: true,
  totpEnabledAt: true,
  emailVerifiedAt: true,
  createdAt: true,
  providerProfile: { select: { id: true, fullName: true } },
  patientProfile: { select: { id: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
  ) {}

  async list(query: ListUsersDto, user: AuthenticatedUser) {
    const term = query.q?.slice(0, 80);
    const users = await this.prisma.user.findMany({
      where: {
        organizationId: user.organizationId,
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(term
          ? {
              OR: [
                { email: { contains: term, mode: "insensitive" } },
                { firstName: { contains: term, mode: "insensitive" } },
                { lastName: { contains: term, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: userSelect,
      orderBy: [{ role: "asc" }, { lastName: "asc" }, { email: "asc" }],
    });
    const now = new Date();
    return users.map(({ avatarKey, lockedUntil, emailVerifiedAt, totpEnabledAt, ...rest }) => ({
      twoFactorEnabled: Boolean(totpEnabledAt),
      ...rest,
      emailVerified: Boolean(emailVerifiedAt),
      avatarUrl: avatarUrlFor(rest.id, avatarKey),
      locked: Boolean(lockedUntil && lockedUntil > now),
      isSelf: rest.id === user.id,
    }));
  }

  async update(id: string, dto: UpdateUserDto, user: AuthenticatedUser, ipAddress?: string) {
    const target = await this.prisma.user.findFirst({
      where: { id, organizationId: user.organizationId },
      select: {
        id: true, role: true, status: true, email: true, firstName: true, primaryUserId: true, isSuperAdmin: true,
        accessOffBy: true, rejectedAt: true, viaAgencyId: true,
        primaryUser: { select: { isSuperAdmin: true } }, _count: { select: { hospitalProfiles: true } },
      },
    });
    if (!target) throw new NotFoundException("User not found.");
    if ((target.isSuperAdmin || target.primaryUser?.isSuperAdmin) && !user.isSuperAdmin) {
      throw new ForbiddenException("The Super Admin's access can't be changed here.");
    }
    if (target.status === UserStatus.PENDING_APPROVAL || target.rejectedAt) {
      throw new BadRequestException("Approve or reject this sign-up in the Admin Panel, so it gets the right ID and records.");
    }
    if (dto.status && dto.status !== target.status && (target.accessOffBy || target.viaAgencyId)) {
      throw new BadRequestException("Turn this person's access on or off in the Admin Panel.");
    }
    if (dto.role && dto.role !== target.role) {
      if (target.primaryUserId || target._count.hospitalProfiles || target.viaAgencyId) {
        throw new BadRequestException("This person uses more than one hospital, so their role can't be changed.");
      }
      if (dto.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(user);
      // Making someone an administrator, or changing one, is for the Super Admin only.
      if ((dto.role === UserRole.ADMIN || target.role === UserRole.ADMIN) && !user.isSuperAdmin) {
        throw new ForbiddenException("Only the Super Admin can make someone an administrator or change an administrator's role.");
      }
    }

    if (target.id === user.id && (dto.status === UserStatus.INACTIVE || (dto.role && dto.role !== target.role))) {
      throw new BadRequestException("You can't deactivate your own account or change your own role. Ask another administrator.");
    }
    if (dto.role && target.role === UserRole.PATIENT) {
      throw new BadRequestException("Patient portal accounts can't be converted to staff accounts. Invite the person as staff instead.");
    }

    const losingAdmin =
      target.role === UserRole.ADMIN &&
      ((dto.role && dto.role !== UserRole.ADMIN) || dto.status === UserStatus.INACTIVE);
    if (losingAdmin) {
      const otherAdmins = await this.prisma.user.count({
        where: { organizationId: user.organizationId, role: UserRole.ADMIN, status: UserStatus.ACTIVE, id: { not: target.id } },
      });
      if (!otherAdmins) throw new BadRequestException("Your organization must keep at least one active administrator.");
    }

    const roleChanged = Boolean(dto.role && dto.role !== target.role);
    const deactivated = dto.status === UserStatus.INACTIVE && target.status !== UserStatus.INACTIVE;

    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.user.update({
        where: { id },
        data: {
          role: dto.role,
          status: dto.status,
          // Reactivating also clears any sign-in lockout.
          ...(dto.status === UserStatus.ACTIVE ? { lockedUntil: null, failedLoginCount: 0 } : {}),
        },
        select: userSelect,
      });
      if (roleChanged || deactivated) {
        // New permissions (or no access) take effect on the next request, not at token expiry.
        await transaction.session.updateMany({
          where: { userId: id, organizationId: user.organizationId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: deactivated ? "ACCOUNT_DEACTIVATED" : "ROLE_CHANGED" },
        });
      }
      if (roleChanged && target.role === UserRole.DOCTOR) {
        await transaction.provider.updateMany({ where: { userId: id, organizationId: user.organizationId }, data: { userId: null } });
      }
      await recordAudit(transaction, user, "USER_UPDATED", "User", id, {
        details: {
          ...(roleChanged ? { roleFrom: target.role, roleTo: dto.role } : {}),
          ...(dto.status && dto.status !== target.status ? { statusFrom: target.status, statusTo: dto.status } : {}),
        },
        ipAddress,
      });
      return result;
    });

    // A biller who joins or leaves an agency gets or loses its connected hospitals.
    if (target.role === UserRole.BILLING_SPECIALIST || updated.role === UserRole.BILLING_SPECIALIST) {
      await this.profiles.syncAgency(this.prisma, user.organizationId);
    }

    const { avatarKey, lockedUntil, emailVerifiedAt, totpEnabledAt, ...rest } = updated;
    return {
      ...rest,
      emailVerified: Boolean(emailVerifiedAt),
      avatarUrl: avatarUrlFor(rest.id, avatarKey),
      locked: Boolean(lockedUntil && lockedUntil > new Date()),
      isSelf: rest.id === user.id,
    };
  }
}
