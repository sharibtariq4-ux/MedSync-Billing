import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { Permission } from "../auth/permissions";
import { createOpaqueToken, hashToken } from "../auth/tokens";
import { PrismaService } from "../prisma/prisma.service";
import { CreateInvitationDto } from "./dto/create-invitation.dto";

const INVITATION_TTL_DAYS = 7;

const invitationSelect = {
  id: true,
  email: true,
  role: true,
  firstName: true,
  lastName: true,
  patientId: true,
  providerId: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  createdAt: true,
  invitedBy: { select: { email: true, firstName: true, lastName: true } },
} as const;

@Injectable()
export class InvitationService {
  constructor(private readonly prisma: PrismaService) {}

  list(user: AuthenticatedUser) {
    const staffManager = user.permissions.includes(Permission.UsersManage);
    return this.prisma.invitation.findMany({
      where: {
        organizationId: user.organizationId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        // Front-desk staff only see the patient-portal invitations they can issue.
        ...(staffManager ? {} : { role: UserRole.PATIENT }),
      },
      select: invitationSelect,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  async create(dto: CreateInvitationDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertCanInvite(dto.role, user);

    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ConflictException("An account with this email already exists.");
    }

    if (dto.role === UserRole.PATIENT) {
      if (!dto.patientId) {
        throw new BadRequestException("Choose the patient record this portal invitation is for.");
      }
      const patient = await this.prisma.patient.findFirst({
        where: { id: dto.patientId, organizationId: user.organizationId },
        select: { userId: true },
      });
      if (!patient) throw new NotFoundException("Patient record was not found.");
      if (patient.userId) throw new ConflictException("This patient already has a portal account.");
    } else if (dto.patientId) {
      throw new BadRequestException("Only patient invitations can be linked to a patient record.");
    }

    if (dto.providerId) {
      if (dto.role !== UserRole.DOCTOR) {
        throw new BadRequestException("Only doctor invitations can be linked to a provider record.");
      }
      const provider = await this.prisma.provider.findFirst({
        where: { id: dto.providerId, organizationId: user.organizationId },
        select: { userId: true },
      });
      if (!provider) throw new NotFoundException("Provider record was not found.");
      if (provider.userId) throw new ConflictException("This provider is already linked to an account.");
    }

    const token = createOpaqueToken();
    const invitation = await this.prisma.$transaction(async (transaction) => {
      // Re-inviting an address replaces any earlier pending invitation.
      await transaction.invitation.updateMany({
        where: { organizationId: user.organizationId, email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      const created = await transaction.invitation.create({
        data: {
          organizationId: user.organizationId,
          email,
          role: dto.role,
          firstName: dto.firstName?.trim(),
          lastName: dto.lastName?.trim(),
          patientId: dto.patientId,
          providerId: dto.providerId,
          tokenHash: hashToken(token),
          invitedById: user.id,
          expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000),
        },
        select: invitationSelect,
      });

      await transaction.auditEvent.create({
        data: {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "INVITATION_CREATED",
          entityType: "Invitation",
          entityId: created.id,
          details: { role: dto.role, email },
          ipAddress,
        },
      });
      return created;
    });

    // No email provider is configured yet, so the one-time link is returned to the
    // inviter to deliver. It cannot be retrieved again; only its hash is stored.
    return { invitation, acceptPath: `/invite/${token}`, delivery: "MANUAL" as const };
  }

  async revoke(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const invitation = await this.prisma.invitation.findFirst({
      where: { id, organizationId: user.organizationId, acceptedAt: null, revokedAt: null },
      select: { id: true, role: true },
    });
    if (!invitation) throw new NotFoundException("Pending invitation was not found.");
    this.assertCanInvite(invitation.role, user);

    await this.prisma.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.prisma.auditEvent.create({
      data: {
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: "INVITATION_REVOKED",
        entityType: "Invitation",
        entityId: id,
        ipAddress,
      },
    });
    return { success: true };
  }

  private assertCanInvite(role: UserRole, user: AuthenticatedUser) {
    if (user.permissions.includes(Permission.UsersManage)) return;
    if (role === UserRole.PATIENT && user.permissions.includes(Permission.PatientsInvite)) return;
    throw new ForbiddenException("You do not have permission to send this invitation.");
  }
}
