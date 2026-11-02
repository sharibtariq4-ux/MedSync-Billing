import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { ChangeStatusDto, CreateAppointmentDto, ListAppointmentsDto, UpdateAppointmentDto } from "./dto/appointment.dto";
import { AppointmentService } from "./appointment.service";

/**
 * Staff with appointments.* act organization-wide; doctors are scoped to their
 * own provider record and patients to their own chart (enforced in the service).
 */
@Controller("appointments")
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class AppointmentController {
  constructor(private readonly appointments: AppointmentService) {}

  @Get()
  list(@Query() query: ListAppointmentsDto, @CurrentUser() user: AuthenticatedUser) {
    this.assertCanRead(user);
    return this.appointments.list(query, user);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    this.assertCanRead(user);
    return this.appointments.get(id, user);
  }

  @Post()
  create(@Body() dto: CreateAppointmentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.assertCanWrite(user);
    return this.appointments.create(dto, user, request.ip);
  }

  @Patch(":id")
  @RequirePermissions(Permission.AppointmentsWrite)
  update(@Param("id") id: string, @Body() dto: UpdateAppointmentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.appointments.update(id, dto, user, request.ip);
  }

  @Post(":id/status")
  @HttpCode(200)
  changeStatus(@Param("id") id: string, @Body() dto: ChangeStatusDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.assertCanWrite(user);
    return this.appointments.changeStatus(id, dto, user, request.ip);
  }

  private assertCanRead(user: AuthenticatedUser) {
    if (!user.permissions.includes(Permission.AppointmentsRead) && !user.permissions.includes(Permission.SelfPortal)) {
      throw new ForbiddenException("You do not have permission to view appointments.");
    }
  }

  private assertCanWrite(user: AuthenticatedUser) {
    if (!user.permissions.includes(Permission.AppointmentsWrite) && !user.permissions.includes(Permission.SelfPortal)) {
      throw new ForbiddenException("You do not have permission to manage appointments.");
    }
  }
}
