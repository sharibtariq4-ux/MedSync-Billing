// API › Access › users · HTTP routes (controller) · used by: Admin › User Management
// What it does: HTTP routes under /api/v1/users. Each route checks sign-in and permissions, then calls the service.
import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { ListUsersDto, UpdateUserDto } from "./dto/update-user.dto";
import { UserService } from "./user.service";

@Controller("users")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.UsersManage)
export class UserController {
  constructor(private readonly users: UserService) {}

  @Get()
  list(@Query() query: ListUsersDto, @CurrentUser() user: AuthenticatedUser) {
    return this.users.list(query, user);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateUserDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.users.update(id, dto, user, request.ip);
  }
}
