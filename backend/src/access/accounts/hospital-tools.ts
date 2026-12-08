// API › Access › accounts · helper · used by: Admin panel, sign-up and all portals
// What it does: Hospital tools for administrators: login activity, and sharing staff IDs by email or WhatsApp (routes, service and request shapes in one file).
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { AccountType, Prisma, UserRole } from "@prisma/client";
import { IsEmail, IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength } from "class-validator";
import type { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { describeDevice } from "../auth/login-notice.service";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { entitlementsOf, FEATURE_NAMES, type Feature } from "../../platform/common/entitlements";
import { PAGE_SIZE } from "../../platform/common/paging";
import { sendWhatsApp } from "../../platform/common/whatsapp";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

const ROLE_NAMES: Record<UserRole, string> = { ADMIN: "Admin", DOCTOR: "Doctor", RECEPTIONIST: "Receptionist", BILLING_SPECIALIST: "Biller", PATIENT: "Patient" };
const PORTAL_SLUGS: Record<UserRole, string> = { ADMIN: "admin", DOCTOR: "doctor", RECEPTIONIST: "receptionist", BILLING_SPECIALIST: "billing", PATIENT: "patient" };

export class LoginActivityQueryDto {
  @IsOptional() @IsIn(Object.values(UserRole)) role?: UserRole;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsString() @MaxLength(40) after?: string;
}

export class ShareDto {
  /** A staff ID (DOC-, REC-, BILL-, ADM-) or a patient ID (PAT-). */
  @Matches(/^[A-Za-z]{2,5}-\d{3,8}$/, { message: "That isn't an ID." }) code!: string;
  /** The patient's private QR sign-up link, when sharing one. It must be a MedSync link. */
  @IsOptional() @IsString() @MaxLength(500) link?: string;
}

export class ShareEmailDto extends ShareDto {
  @IsEmail({}, { message: "Enter a valid email address." }) @MaxLength(254) to!: string;
}

export class ShareWhatsAppDto extends ShareDto {
  /** The person's WhatsApp number. Empty lets the administrator choose the chat in WhatsApp. */
  @IsOptional() @Matches(/^$|^\+?[0-9][0-9 -]{6,19}$/, { message: "Enter the WhatsApp number with the country code, such as +92 300 1234567." }) to?: string;
}

/** Login activity and sending IDs: both depend on the hospital's plan. */
@Injectable()
export class HospitalToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  /** Refuses with "Upgrade your plan" when the hospital's plan doesn't include the feature. */
  async assertFeature(user: AuthenticatedUser, feature: Feature) {
    if (user.isSuperAdmin) return;
    const plan = await entitlementsOf(this.prisma, user.organizationId);
    if (plan && !plan.features.includes(feature)) {
      throw new ForbiddenException({ code: "FEATURE_LOCKED", message: `${FEATURE_NAMES[feature]} isn't in your plan (${plan.planName}). Upgrade your plan to use it.`, feature });
    }
  }

  /** The Super Admin in their own workspace sees every hospital's sign-ins; everyone else, their hospital's. */
  private async scope(user: AuthenticatedUser) {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { loginActivitySeenAt: true, accountType: true } });
    const everyHospital = user.isSuperAdmin && org.accountType === AccountType.PLATFORM;
    return { seen: org.loginActivitySeenAt, everyHospital, where: everyHospital ? {} : { organizationId: user.organizationId } };
  }

  async loginActivity(user: AuthenticatedUser, query: LoginActivityQueryDto) {
    await this.assertFeature(user, "LOGIN_ACTIVITY");
    const { seen, everyHospital, where: scope } = await this.scope(user);
    const where: Prisma.LoginEventWhereInput = {
      ...scope,
      ...(query.role ? { role: query.role } : {}),
      ...(query.from || query.to ? { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } } : {}),
    };
    const rows = await this.prisma.loginEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      include: { organization: { select: { name: true, joinCode: true } } },
    });
    return {
      unread: await this.unreadCount(scope, seen),
      everyHospital,
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        role: row.role,
        memberCode: row.memberCode,
        device: describeDevice(row.userAgent),
        ipAddress: row.ipAddress,
        emailed: Boolean(row.emailedAt),
        ownerEmailed: Boolean(row.ownerEmailedAt),
        createdAt: row.createdAt,
        unread: !seen || row.createdAt > seen,
        ...(everyHospital ? { hospital: { name: row.organization.name, code: row.organization.joinCode } } : {}),
      })),
    };
  }

  async unread(user: AuthenticatedUser) {
    const plan = user.isSuperAdmin ? null : await entitlementsOf(this.prisma, user.organizationId);
    if (plan && !plan.features.includes("LOGIN_ACTIVITY")) return { count: 0 };
    const { seen, where } = await this.scope(user);
    return { count: await this.unreadCount(where, seen) };
  }

  async markSeen(user: AuthenticatedUser) {
    await this.prisma.organization.update({ where: { id: user.organizationId }, data: { loginActivitySeenAt: new Date() } });
    return { count: 0 };
  }

  private unreadCount(scope: Prisma.LoginEventWhereInput, seen: Date | null) {
    return this.prisma.loginEvent.count({ where: { ...scope, ...(seen ? { createdAt: { gt: seen } } : {}) } });
  }

  /* ---------- Sending an ID ---------- */

  async emailId(user: AuthenticatedUser, dto: ShareEmailDto, ipAddress?: string) {
    await this.assertFeature(user, "EMAIL_SHARING");
    const message = await this.message(user, dto);
    this.mail.assertConfigured();
    await this.mail.send({
      to: dto.to.trim().toLowerCase(),
      subject: `Your MedSync ${ROLE_NAMES[message.role]} ID for ${message.hospital}`,
      text: message.lines.join("\n"),
      html: emailLayout(`Your ${ROLE_NAMES[message.role]} ID`, message.lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join("")),
      // Answers go to the hospital, not to MedSync.
      replyTo: message.hospitalEmail ?? undefined,
    });
    await this.audit(user, message.organizationId, "ID_SENT_BY_EMAIL", message.code, ipAddress);
    return { sent: true };
  }

  async whatsappId(user: AuthenticatedUser, dto: ShareWhatsAppDto, ipAddress?: string) {
    await this.assertFeature(user, "WHATSAPP_SHARING");
    const message = await this.message(user, dto);
    const result = await sendWhatsApp(dto.to ?? "", message.lines.join("\n"));
    await this.audit(user, message.organizationId, "ID_SENT_BY_WHATSAPP", message.code, ipAddress);
    return result;
  }

  /** The ID must belong to this hospital, and the person must be allowed to hand it out. */
  private async message(user: AuthenticatedUser, dto: ShareDto) {
    const code = dto.code.trim().toUpperCase();
    // Everyone sends their own hospital's IDs. The Super Admin can send any hospital's.
    const scope = user.isSuperAdmin ? {} : { organizationId: user.organizationId };
    let role: UserRole;
    let organizationId: string;
    if (code.startsWith("PAT-")) {
      if (!user.permissions.includes(Permission.PatientsInvite)) throw new ForbiddenException("You can't send patient IDs.");
      const chart = await this.prisma.patient.findFirst({ where: { ...scope, memberCode: code }, select: { organizationId: true }, orderBy: { createdAt: "desc" } });
      if (!chart) throw new NotFoundException("That patient ID isn't in this hospital.");
      role = UserRole.PATIENT;
      organizationId = chart.organizationId;
    } else {
      if (!user.permissions.includes(Permission.UsersManage)) throw new ForbiddenException("Only the administrator can send staff IDs.");
      const id = await this.prisma.memberId.findFirst({ where: { ...scope, code }, select: { role: true, status: true, organizationId: true } });
      if (!id) throw new NotFoundException("That ID isn't in this hospital.");
      if (id.status !== "AVAILABLE") throw new BadRequestException("That ID was already used or revoked.");
      role = id.role;
      organizationId = id.organizationId;
    }
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, joinCode: true, hospitalEmail: true } });
    const origin = this.origin();
    const link = dto.link?.trim();
    if (link && !link.startsWith(`${origin}/`)) throw new BadRequestException("Only MedSync sign-up links can be sent.");
    const lines = [
      `Hello. ${org.name} made a MedSync ${ROLE_NAMES[role]} ID for you.`,
      "",
      `Your ID: ${code}`,
      `Hospital: ${org.name}`,
      org.joinCode ? `Hospital code: ${org.joinCode}` : null,
      `Sign up here: ${link || `${origin}/portal/${PORTAL_SLUGS[role]}/register`}`,
      "",
      "Keep this ID private. After you sign up, the hospital approves your account.",
    ].filter((line): line is string => line !== null);
    return { code, role, organizationId, hospital: org.name, hospitalEmail: org.hospitalEmail, lines };
  }

  private audit(user: AuthenticatedUser, organizationId: string, action: string, code: string, ipAddress?: string) {
    // Written in the ID's hospital; the actor is named only when they belong to it.
    return this.prisma.auditEvent.create({ data: { organizationId, actorUserId: organizationId === user.organizationId ? user.id : null, action, entityType: "MemberId", entityId: code, ipAddress, details: { by: user.accountId } } });
  }

  private origin() {
    return (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").split(",")[0].trim().replace(/\/$/, "");
  }
}

@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class HospitalToolsController {
  constructor(private readonly tools: HospitalToolsService) {}

  @Get("login-activity")
  @RequirePermissions(Permission.UsersManage)
  loginActivity(@Query() query: LoginActivityQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tools.loginActivity(user, query);
  }

  @Get("login-activity/unread")
  @RequirePermissions(Permission.UsersManage)
  unread(@CurrentUser() user: AuthenticatedUser) {
    return this.tools.unread(user);
  }

  @Post("login-activity/seen")
  @HttpCode(200)
  @RequirePermissions(Permission.UsersManage)
  seen(@CurrentUser() user: AuthenticatedUser) {
    return this.tools.markSeen(user);
  }

  /** Staff IDs need users.manage and patient IDs patients.invite (checked in the service). */
  @Post("share/email")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  email(@Body() dto: ShareEmailDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tools.emailId(user, dto, request.ip);
  }

  @Post("share/whatsapp")
  @HttpCode(200)
  whatsapp(@Body() dto: ShareWhatsAppDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tools.whatsappId(user, dto, request.ip);
  }
}
