// API › Access › auth · decorator · used by: all portals (sign-in)
// What it does: Gives a route the signed-in user (@CurrentUser).
import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { AuthenticatedUser } from "./auth.types";

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return request.user;
  },
);