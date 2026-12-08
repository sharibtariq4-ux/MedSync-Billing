// API › Platform › audit · HTTP routes (controller) · used by: all portals (Admin reads it in Audit Logs)
// What it does: HTTP routes under /api/v1/audit-events. Each route checks sign-in and permissions, then calls the service.
import { Controller, Get, Injectable, Module, Query, UseGuards } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { PrismaService } from "../prisma/prisma.service";

export class ListAuditDto {
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  @IsOptional() @IsString() @MaxLength(40) actorUserId?: string;
  /** One person's history: what they did, and what was done to their account. */
  @IsOptional() @IsString() @MaxLength(40) userId?: string;
  @IsOptional() @IsString() @MaxLength(40) entityType?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsString() @MaxLength(40) cursor?: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(100) limit?: number;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first, cursor-paginated, always scoped to the caller's organization. */
  async list(query: ListAuditDto, user: AuthenticatedUser) {
    const limit = query.limit ?? 50;
    const where: Prisma.AuditEventWhereInput = {
      organizationId: user.organizationId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.userId ? { OR: [{ actorUserId: query.userId }, { entityType: "User", entityId: query.userId }] } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.from || query.to
        ? { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lt: new Date(query.to) } : {}) } }
        : {}),
    };
    const rows = await this.prisma.auditEvent.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        details: true,
        ipAddress: true,
        createdAt: true,
        actor: { select: { id: true, email: true, firstName: true, lastName: true, role: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const actions = await this.prisma.auditEvent.findMany({
      where: { organizationId: user.organizationId },
      select: { action: true },
      distinct: ["action"],
      orderBy: { action: "asc" },
    });
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null, actions: actions.map((row) => row.action) };
  }
}

@Controller("audit-events")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.AuditRead)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query() query: ListAuditDto, @CurrentUser() user: AuthenticatedUser) {
    return this.audit.list(query, user);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AuditController],
  providers: [AuditService],
})
export class AuditModule {}
