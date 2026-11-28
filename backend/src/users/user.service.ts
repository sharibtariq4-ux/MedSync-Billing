import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../common/audit";
import { emailLayout, escapeHtml, MailService } from "../mail/mail.service";
import { avatarUrlFor } from "../me/avatar.storage";
import { PrismaService } from "../prisma/prisma.service";
import { ListUsersDto, UpdateUserDto } from "./dto/update-user.dto";

const userSelect = {
  id: true,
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

/** Portal path segment per role, for links in emails. */
const PORTAL_SLUGS: Record<UserRole, string> = {
  ADMIN: "admin",
  DOCTOR: "doctor",
  PATIENT: "patient",
  RECEPTIONIST: "receptionist",
  BILLING_SPECIALIST: "billing",
};

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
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
      take: 500,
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
      select: { id: true, role: true, status: true, email: true, firstName: true },
    });
    if (!target) throw new NotFoundException("User not found.");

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

    if (target.status === UserStatus.PENDING_APPROVAL && updated.status === UserStatus.ACTIVE) {
      await this.sendApprovalEmail(target.email, target.firstName, updated.role);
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

  /** Best effort: approval already succeeded, so a mail failure is only logged. */
  private async sendApprovalEmail(email: string, firstName: string | null, role: UserRole) {
    if (!this.mail.isConfigured()) return;
    const origin = this.config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000").replace(/\/$/, "");
    const link = `${origin}/portal/${PORTAL_SLUGS[role]}/login`;
    const greeting = firstName ? `Hello ${firstName},` : "Hello,";
    try {
      await this.mail.send({
        to: email,
        subject: "Your MedSync Billing access was approved",
        text: `${greeting}\n\nAn administrator approved your MedSync Billing account. You can now log in: ${link}`,
        html: emailLayout(
          "Your access was approved",
          `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(greeting)}</p>
<p style="margin:0 0 20px;line-height:1.6">An administrator approved your MedSync Billing account. You can log in now.</p>
<p style="margin:0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#438bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Log in to MedSync</a></p>`,
        ),
      });
    } catch (error) {
      this.logger.warn(`Approval email to user could not be sent: ${String(error)}`);
    }
  }
}
