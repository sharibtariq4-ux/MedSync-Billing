// API › Access › auth · access check (guard) · used by: all portals (sign-in)
// What it does: Blocks a request unless the user's role has every permission the route needs.
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSIONS_KEY } from "./permissions.decorator";
import { Permission } from "./permissions";
import { AuthenticatedUser } from "./auth.types";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const granted = request.user?.permissions ?? [];
    if (!required.every((permission) => granted.includes(permission))) {
      throw new ForbiddenException("You do not have permission to perform this action.");
    }

    return true;
  }
}
