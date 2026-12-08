// API › Access › accounts · helper · used by: Admin panel, sign-up and all portals
// What it does: The Super Admin's tools: make a hospital with its administrator, change plan limits and list purchases (routes, service and request shapes in one file).
import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { AccountType, Prisma, UserRole } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from "class-validator";
import type { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { PAGE_SIZE } from "../../platform/common/paging";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { PROVISIONED_TYPES, ProvisioningService } from "./provisioning.service";

const seat = () => Transform(({ value }) => (value === "" || value === undefined ? null : value));
const money = { maxDecimalPlaces: 2 };

/** null: use the package's number. 0: this role (and its portal) is off for the account. */
export class AccountLimitsDto {
  @seat() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) doctors!: number | null;
  @seat() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) receptionists!: number | null;
  @seat() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(100_000) billers!: number | null;
  @seat() @ValidateIf((_, value) => value !== null) @IsInt() @Min(0) @Max(10_000_000) patientsPerMonth!: number | null;
}

export class CreateWithAdminDto extends AccountLimitsDto {
  @IsIn(PROVISIONED_TYPES, { message: "Choose a plan." }) type!: AccountType;
  @IsString() @MinLength(2) @MaxLength(120) hospitalName!: string;
  @IsEmail({}, { message: "Enter a valid hospital email." }) @MaxLength(254) hospitalEmail!: string;
  @IsOptional() @Matches(/^$|^\+?[0-9][0-9 -]{6,19}$/, { message: "Enter a phone number, such as +92 300 1234567." }) phone?: string;
  @IsIn(["PK", "OTHER"]) country!: "PK" | "OTHER";
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsIn(["MONTHLY", "YEARLY"]) cycle!: "MONTHLY" | "YEARLY";
  @IsOptional() @IsNumber(money) @Min(0) @Max(100_000_000) price?: number;
  @IsOptional() @IsString() @MaxLength(80) adminFirstName?: string;
  @IsOptional() @IsString() @MaxLength(80) adminLastName?: string;
}

export class PurchaseQueryDto {
  @IsOptional() @IsIn(["TEST", "PAID"]) status?: "TEST" | "PAID";
  @IsOptional() @IsString() @MaxLength(40) after?: string;
}

/** Only the Super Admin (the owner of MedSync) gets past assertOwner. */
@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provisioning: ProvisioningService,
  ) {}

  private assertOwner(user: AuthenticatedUser) {
    if (!user.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can do this.");
  }

  async purchases(user: AuthenticatedUser, query: PurchaseQueryDto) {
    this.assertOwner(user);
    const rows = await this.prisma.purchase.findMany({
      where: query.status ? { status: query.status } : {},
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      include: { organization: { select: { id: true, name: true, joinCode: true, deletedAt: true } } },
    });
    const plans = new Map((await this.prisma.packagePlan.findMany({ select: { type: true, name: true } })).map((row) => [row.type, row.name]));
    const admins = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: rows.map((row) => row.adminUserId).filter((id): id is string => Boolean(id)) } }, select: { id: true, memberCode: true, status: true, mustChangePassword: true } }))
        .map((row) => [row.id, row]),
    );
    return rows.map((row) => ({
      id: row.id,
      plan: plans.get(row.planType) ?? row.planType,
      planType: row.planType,
      cycle: row.cycle,
      amount: row.amount.toFixed(2),
      currency: row.currency,
      status: row.status,
      provider: row.provider,
      hospitalName: row.hospitalName,
      buyerEmail: row.buyerEmail,
      buyerPhone: row.buyerPhone,
      hospital: row.organization && { id: row.organization.id, name: row.organization.name, code: row.organization.joinCode, deleted: Boolean(row.organization.deletedAt) },
      admin: row.adminUserId ? { id: row.adminUserId, memberCode: admins.get(row.adminUserId)?.memberCode ?? null, status: admins.get(row.adminUserId)?.status ?? null, signedIn: admins.get(row.adminUserId) ? !admins.get(row.adminUserId)!.mustChangePassword : false } : null,
      createdAt: row.createdAt,
    }));
  }

  /** Every hospital's administrator (and every single doctor, who is their own administrator). */
  async admins(user: AuthenticatedUser) {
    this.assertOwner(user);
    const rows = await this.prisma.user.findMany({
      where: {
        isSuperAdmin: false,
        deletedAt: null,
        NOT: { primaryUser: { isSuperAdmin: true } },
        OR: [{ role: UserRole.ADMIN }, { role: UserRole.DOCTOR, organization: { accountType: AccountType.SOLO_DOCTOR } }],
        organization: { accountType: { not: AccountType.PLATFORM }, deletedAt: null },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: {
        id: true, firstName: true, lastName: true, email: true, memberCode: true, role: true, status: true, blockedAt: true,
        mustChangePassword: true, tempPasswordExpiresAt: true, lastLoginAt: true, createdAt: true,
        organization: { select: { id: true, name: true, accountType: true, joinCode: true, hospitalEmail: true } },
      },
    });
    return rows.map(({ firstName, lastName, ...row }) => ({
      ...row,
      name: [firstName, lastName].filter(Boolean).join(" ") || row.email,
      waitingForFirstSignIn: row.mustChangePassword,
      temporaryPasswordExpired: Boolean(row.tempPasswordExpiresAt && row.tempPasswordExpiresAt <= new Date()),
    }));
  }

  async createWithAdmin(user: AuthenticatedUser, dto: CreateWithAdminDto, ipAddress?: string) {
    this.assertOwner(user);
    return this.provisioning.provision({
      type: dto.type,
      hospitalName: dto.hospitalName,
      hospitalEmail: dto.hospitalEmail,
      phone: dto.phone,
      country: dto.country,
      timezone: dto.timezone,
      cycle: dto.cycle,
      price: dto.price,
      limits: { doctors: dto.doctors, receptionists: dto.receptionists, billers: dto.billers, patientsPerMonth: dto.patientsPerMonth },
      adminFirstName: dto.adminFirstName,
      adminLastName: dto.adminLastName,
      actorId: user.accountId,
      ipAddress,
    });
  }

  async setLimits(user: AuthenticatedUser, organizationId: string, dto: AccountLimitsDto, ipAddress?: string) {
    this.assertOwner(user);
    const sub = await this.prisma.subscription.findUnique({ where: { organizationId } });
    if (!sub) throw new NotFoundException("That account has no package yet. Set its package first.");
    const data = { maxDoctors: dto.doctors, maxReceptionists: dto.receptionists, maxBillers: dto.billers, maxPatientsPerMonth: dto.patientsPerMonth };
    await this.prisma.$transaction([
      this.prisma.subscription.update({ where: { organizationId }, data }),
      this.prisma.auditEvent.create({ data: { organizationId, actorUserId: null, action: "PLAN_LIMITS_CHANGED", entityType: "Organization", entityId: organizationId, ipAddress, details: { ...data, by: user.accountId } as Prisma.InputJsonObject } }),
    ]);
    return { saved: true };
  }

  /** Shown once to the Super Admin, who passes it on. Their old sessions end. */
  async resetTemporaryPassword(user: AuthenticatedUser, userId: string, ipAddress?: string) {
    this.assertOwner(user);
    const target = await this.prisma.user.findFirst({ where: { id: userId, primaryUserId: null, isSuperAdmin: false, deletedAt: null }, select: { id: true, organizationId: true, memberCode: true, loginEmail: true, organization: { select: { joinCode: true, name: true } } } });
    if (!target) throw new NotFoundException("That administrator wasn't found.");
    const result = await this.provisioning.newTemporaryPassword(target.id);
    await this.prisma.auditEvent.create({ data: { organizationId: target.organizationId, actorUserId: null, action: "ADMIN_TEMP_PASSWORD_RESET", entityType: "User", entityId: target.id, ipAddress, details: { by: user.accountId } } });
    return { ...result, adminId: target.memberCode, email: target.loginEmail, hospitalCode: target.organization.joinCode, hospitalName: target.organization.name };
  }
}

@Controller("panel")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.UsersManage)
export class SuperAdminController {
  constructor(private readonly owner: SuperAdminService) {}

  @Get("purchases")
  purchases(@Query() query: PurchaseQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.owner.purchases(user, query);
  }

  @Get("admins")
  admins(@CurrentUser() user: AuthenticatedUser) {
    return this.owner.admins(user);
  }

  @Post("accounts/with-admin")
  createWithAdmin(@Body() dto: CreateWithAdminDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.owner.createWithAdmin(user, dto, request.ip);
  }

  @Put("accounts/:id/limits")
  setLimits(@Param("id") id: string, @Body() dto: AccountLimitsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.owner.setLimits(user, id, dto, request.ip);
  }

  @Post("admins/:id/temporary-password")
  @HttpCode(200)
  resetTemporaryPassword(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.owner.resetTemporaryPassword(user, id, request.ip);
  }
}
