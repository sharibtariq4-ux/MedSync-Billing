// API › Access › auth · access check (guard) · used by: all portals (sign-in)
// What it does: Checks the sign-in token (cookie or header) on protected routes, loads the signed-in user, and enforces two-step sign-in, first-password and demo-hospital rules.
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { OrganizationStatus, UserRole, UserStatus } from "@prisma/client";
import { Request } from "express";
import { ALLOW_WITHOUT_TWO_FACTOR_KEY } from "./allow-without-two-factor.decorator";
import { ALLOW_BEFORE_PASSWORD_CHANGE_KEY } from "./allow-before-password-change.decorator";
import { ACCESS_COOKIE, readCookie } from "./auth-cookies";
import { AccessTokenPayload, AuthenticatedUser } from "./auth.types";
import { permissionsForRole } from "./permissions";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { DEMO_LOCKED, NOT_IN_DEMO_KEY } from "../../platform/common/demo-mode";

type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, bearerToken] = (request.headers.authorization ?? "").split(" ");
    const token = scheme === "Bearer"
      ? bearerToken
      : readCookie(request.headers.cookie, ACCESS_COOKIE);

    if (!token) {
      throw new UnauthorizedException("A valid session is required.");
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
      });
    } catch {
      throw new UnauthorizedException("The access token is invalid or expired.");
    }

    if (!payload.sid) {
      throw new UnauthorizedException("The access token is invalid or expired.");
    }

    // The session check means a revoked session ("sign out everywhere",
    // deactivation, refresh-token theft) stops working immediately.
    let record;
    try {
      record = await this.prisma.user.findFirst({
        where: {
          id: payload.sub,
          organizationId: payload.organizationId,
          status: UserStatus.ACTIVE,
          organization: { status: OrganizationStatus.ACTIVE },
          sessions: {
            some: { id: payload.sid, revokedAt: null, expiresAt: { gt: new Date() } },
          },
        },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          memberCode: true,
          isSuperAdmin: true,
          totpEnabledAt: true,
          primaryUserId: true,
          mustChangePassword: true,
          primaryUser: { select: { totpEnabledAt: true, isSuperAdmin: true, mustChangePassword: true } },
          organization: { select: { requireTwoFactor: true, accountType: true, isPublicDemo: true } },
        },
      });
    } catch {
      throw new ServiceUnavailableException("Session validation is temporarily unavailable.");
    }

    if (!record) throw new UnauthorizedException("The session has ended. Please sign in again.");
    const { organization, primaryUser, primaryUserId, ...own } = record;
    // Two-step sign-in and Super Admin rights belong to the person, so they're read from the main profile.
    const { totpEnabledAt, isSuperAdmin, mustChangePassword } = primaryUser ?? own;
    const user = { id: own.id, organizationId: own.organizationId, email: own.email, role: own.role, memberCode: own.memberCode };

    // Signed in with the hospital's shared starter key: only choosing a password is open.
    if (mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_BEFORE_PASSWORD_CHANGE_KEY, [context.getHandler(), context.getClass()]);
      if (!allowed) throw new ForbiddenException({ code: "PASSWORD_CHANGE_REQUIRED", message: "Choose your own password to continue." });
    }

    if (organization.requireTwoFactor && user.role !== UserRole.PATIENT && !totpEnabledAt) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_TWO_FACTOR_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!allowed) {
        throw new ForbiddenException("Your organization requires two-step sign-in. Turn it on in Settings > Security to continue.");
      }
    }
    // Shared demo accounts can't change how anyone signs in to them.
    if (organization.isPublicDemo && request.method !== "GET") {
      const locked = this.reflector.getAllAndOverride<boolean>(NOT_IN_DEMO_KEY, [context.getHandler(), context.getClass()]);
      if (locked) throw new ForbiddenException({ code: "DEMO_LOCKED", message: DEMO_LOCKED });
    }
    request.user = {
      ...user,
      sessionId: payload.sid,
      accountId: primaryUserId ?? user.id,
      isSuperAdmin: Boolean(isSuperAdmin),
      accountType: organization.accountType,
      permissions: permissionsForRole(user.role, organization.accountType),
      ...(organization.isPublicDemo ? { isDemo: true } : {}),
    };
    return true;
  }
}
