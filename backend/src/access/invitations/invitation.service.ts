// API › Access › invitations · business logic (service) · used by: Admin and Receptionist
// What it does: Invitations: create a one-time link for staff or a patient, check it and accept it.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { Permission } from "../auth/permissions";
import { createOpaqueToken, hashToken } from "../auth/tokens";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
  ) {}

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
    });
  }

  async create(dto: CreateInvitationDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertCanInvite(dto.role, user);
    if (dto.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(user);

    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { loginEmail: email }, select: { id: true } })) {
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

    // The link is always returned too, in case the email doesn't arrive. It can't be
    // shown again: only its hash is stored.
    const acceptPath = `/invite/${token}`;
    const delivery = (await this.emailLink(email, acceptPath)) ? ("EMAIL" as const) : ("MANUAL" as const);
    return { invitation, acceptPath, delivery };
  }

  private async emailLink(email: string, acceptPath: string): Promise<boolean> {
    if (!this.mail.isConfigured()) return false;
    const link = `${this.config.get<string>("FRONTEND_ORIGIN", "http://localhost:3000").replace(/\/$/, "")}${acceptPath}`;
    try {
      await this.mail.send({
        to: email,
        subject: "Your MedSync invitation",
        text: `You've been invited to create a MedSync account. This link works once and expires in ${INVITATION_TTL_DAYS} days: ${link}`,
        html: emailLayout(
          "You've been invited to MedSync",
          `<p style="margin:0 0 20px;line-height:1.6">Create your account with this link. It works once and expires in ${INVITATION_TTL_DAYS} days.</p>
<p style="margin:0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#438bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Create my account</a></p>`,
        ),
      });
      return true;
    } catch {
      // The mail service logs why; the inviter shares the link instead.
      return false;
    }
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
    // Each account has one administrator, set up by the Super Admin. Nobody else can add one.
    if (role === UserRole.ADMIN) {
      if (user.isSuperAdmin) return;
      throw new ForbiddenException("Only the Super Admin can add an administrator.");
    }
    if (user.permissions.includes(Permission.UsersManage)) return;
    if (role === UserRole.PATIENT && user.permissions.includes(Permission.PatientsInvite)) return;
    throw new ForbiddenException("You do not have permission to send this invitation.");
  }
}
