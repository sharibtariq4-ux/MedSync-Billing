import { Body, Controller, Get, Patch, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { UpdateOrganizationDto } from "./dto/update-organization.dto";
import { OrganizationService } from "./organization.service";

@Controller("organization")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.OrganizationManage)
export class OrganizationController {
  constructor(private readonly organizations: OrganizationService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.organizations.get(user);
  }

  @Patch()
  update(@Body() dto: UpdateOrganizationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.organizations.update(dto, user, request.ip);
  }
}
