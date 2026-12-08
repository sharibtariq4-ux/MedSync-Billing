// API › Access › invitations · HTTP routes (controller) · used by: Admin and Receptionist
// What it does: Access requires patients.invite (admins and receptionists).
import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { CreateInvitationDto } from "./dto/create-invitation.dto";
import { InvitationService } from "./invitation.service";

/**
 * Access requires patients.invite (admins and receptionists). The service further
 * restricts non-patient roles to users.manage holders.
 */
@Controller("invitations")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.PatientsInvite)
export class InvitationController {
  constructor(private readonly invitations: InvitationService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.invitations.list(user);
  }

  @Post()
  create(
    @Body() dto: CreateInvitationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.invitations.create(dto, user, request.ip);
  }

  @Delete(":id")
  revoke(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.invitations.revoke(id, user, request.ip);
  }
}
