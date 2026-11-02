import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { OrganizationStatus, UserStatus } from "@prisma/client";
import { Request } from "express";
import { ACCESS_COOKIE, readCookie } from "./auth-cookies";
import { AccessTokenPayload, AuthenticatedUser } from "./auth.types";
import { permissionsForRole } from "./permissions";
import { PrismaService } from "../prisma/prisma.service";

type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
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
    let user: Omit<AuthenticatedUser, "sessionId" | "permissions"> | null;
    try {
      user = await this.prisma.user.findFirst({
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
        },
      });
    } catch {
      throw new ServiceUnavailableException("Session validation is temporarily unavailable.");
    }

    if (!user) throw new UnauthorizedException("The session has ended. Please sign in again.");
    request.user = {
      ...user,
      sessionId: payload.sid,
      permissions: permissionsForRole(user.role),
    };
    return true;
  }
}
