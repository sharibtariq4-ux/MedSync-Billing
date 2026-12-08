// API › Access › organization · business logic (service) · used by: Admin › Hospital Settings
// What it does: Reads and updates the hospital's settings: details, time zone, claim numbering, billing identity and portal access.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { isValidNpi } from "../../revenue-cycle/billing/billing-rules";
import { isValidTimeZone } from "../me/preferences";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { UpdateOrganizationDto } from "./dto/update-organization.dto";

const organizationSelect = {
  id: true,
  name: true,
  slug: true,
  status: true,
  timezone: true,
  allowPatientSelfRegistration: true,
  requireTwoFactor: true,
  reviewRequestsEnabled: true,
  publicReviewUrl: true,
  contactEmail: true,
  phone: true,
  streetAddress: true,
  city: true,
  region: true,
  postalCode: true,
  currency: true,
  pkrPerUsd: true,
  pkrRateAt: true,
  pkrRateSource: true,
  claimPrefix: true,
  billingNpi: true,
  billingTaxonomyCode: true,
  taxId: true,
  joinCode: true,
  hospitalEmail: true,
  whatsappNumber: true,
  idExpiryDays: true,
  emailNewSignUps: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class OrganizationService {
  constructor(private readonly prisma: PrismaService) {}

  async get(user: AuthenticatedUser) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: organizationSelect,
    });
    if (!organization) throw new NotFoundException("Organization not found.");
    return organization;
  }

  async update(dto: UpdateOrganizationDto, user: AuthenticatedUser, ipAddress?: string) {
    if (dto.timezone !== undefined && !isValidTimeZone(dto.timezone)) {
      throw new BadRequestException("Choose a valid time zone.");
    }
    if (dto.billingNpi && !isValidNpi(dto.billingNpi)) {
      throw new BadRequestException("That billing NPI fails the NPI check digit. Check it against NPPES.");
    }
    if (dto.billingTaxonomyCode) dto.billingTaxonomyCode = dto.billingTaxonomyCode.trim().toUpperCase();
    if (dto.taxId) dto.taxId = `${dto.taxId.replace(/-/g, "").slice(0, 2)}-${dto.taxId.replace(/-/g, "").slice(2)}`;

    const data: Prisma.OrganizationUpdateInput = {};
    for (const [key, value] of Object.entries(dto) as Array<[keyof UpdateOrganizationDto, unknown]>) {
      if (value === undefined) continue;
      (data as Record<string, unknown>)[key] =
        typeof value === "string" ? (value.trim() || (key === "name" ? value : null)) : value;
    }
    if (!Object.keys(data).length) return this.get(user);

    if (typeof data.hospitalEmail === "string") data.hospitalEmail = data.hospitalEmail.toLowerCase();
    if (typeof data.whatsappNumber === "string") {
      const digits = data.whatsappNumber.replace(/[^0-9]/g, "");
      // 03001234567 (Pakistan) becomes +923001234567.
      data.whatsappNumber = digits.startsWith("0") ? `+92${digits.slice(1)}` : `+${digits}`;
    }
    const before = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { hospitalEmail: true } });
    const organization = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.organization
        .update({ where: { id: user.organizationId }, data, select: organizationSelect })
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            throw new ConflictException("Another hospital already uses that hospital email.");
          }
          throw error;
        });
      await transaction.auditEvent.create({
        data: {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "ORGANIZATION_SETTINGS_UPDATED",
          entityType: "Organization",
          entityId: user.organizationId,
          details: { fields: Object.keys(data) },
          ipAddress,
        },
      });
      if (data.hospitalEmail !== undefined && data.hospitalEmail !== before.hospitalEmail) {
        await transaction.auditEvent.create({
          data: {
            organizationId: user.organizationId, actorUserId: user.id, action: "HOSPITAL_EMAIL_CHANGED",
            entityType: "Organization", entityId: user.organizationId, ipAddress, details: { from: before.hospitalEmail, to: updated.hospitalEmail },
          },
        });
      }
      return updated;
    });
    return organization;
  }

  /** A new hospital code. The old one stops working for sign-ups straight away. */
  async regenerateJoinCode(user: AuthenticatedUser, ipAddress?: string) {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`UPDATE "Organization" SET "joinCode" = medsync_join_code("name") WHERE "id" = ${user.organizationId}`;
      const { joinCode } = await transaction.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { joinCode: true } });
      await transaction.auditEvent.create({
        data: {
          organizationId: user.organizationId, actorUserId: user.id, action: "HOSPITAL_CODE_CHANGED",
          entityType: "Organization", entityId: user.organizationId, ipAddress,
        },
      });
      return { joinCode };
    });
  }
}
