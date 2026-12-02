import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { isValidNpi } from "../billing/billing-rules";
import { isValidTimeZone } from "../me/preferences";
import { PrismaService } from "../prisma/prisma.service";
import { UpdateOrganizationDto } from "./dto/update-organization.dto";

const organizationSelect = {
  id: true,
  name: true,
  slug: true,
  status: true,
  timezone: true,
  allowPatientSelfRegistration: true,
  requireTwoFactor: true,
  telehealthBaseUrl: true,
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

    const organization = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.organization.update({
        where: { id: user.organizationId },
        data,
        select: organizationSelect,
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
      return updated;
    });
    return organization;
  }
}
