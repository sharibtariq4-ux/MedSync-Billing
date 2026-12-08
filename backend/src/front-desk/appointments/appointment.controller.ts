// API › Front desk › appointments · HTTP routes (controller) · used by: Receptionist, Doctor, Patient and Admin
// What it does: Staff with appointments.* act organization-wide; doctors are scoped to their own provider record and patients to their own chart (enforced in the service).
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { CancelSeriesDto, ChangeStatusDto, CreateAppointmentDto, CreateGroupDto, CreateSeriesDto, GroupRangeDto, JoinGroupDto, ListAppointmentsDto, UpdateAppointmentDto } from "./dto/appointment.dto";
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

  @Get("attendance/:patientId")
  attendance(@Param("patientId") patientId: string, @CurrentUser() user: AuthenticatedUser) {
    this.assertCanRead(user);
    return this.appointments.attendance(patientId, user);
  }

  // Declared before ":id" so "groups" isn't read as an appointment id.
  @Get("groups")
  listGroups(@Query() query: GroupRangeDto, @CurrentUser() user: AuthenticatedUser) {
    this.assertCanRead(user);
    return this.appointments.listGroups(user, query);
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

  @Post("groups")
  @RequirePermissions(Permission.AppointmentsWrite)
  createGroup(@Body() dto: CreateGroupDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.appointments.createGroup(dto, user, request.ip);
  }

  @Post("groups/:id/join")
  @HttpCode(200)
  joinGroup(@Param("id") id: string, @Body() dto: JoinGroupDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.assertCanWrite(user);
    return this.appointments.joinGroup(id, dto.patientId, user, request.ip);
  }

  @Post("groups/:id/cancel")
  @HttpCode(200)
  @RequirePermissions(Permission.AppointmentsWrite)
  cancelGroup(@Param("id") id: string, @Body() dto: CancelSeriesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.appointments.cancelGroup(id, dto.reason, user, request.ip);
  }

  @Post("series")
  @RequirePermissions(Permission.AppointmentsWrite)
  createSeries(@Body() dto: CreateSeriesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.appointments.createSeries(dto, user, request.ip);
  }

  @Post(":id/cancel-series")
  @HttpCode(200)
  @RequirePermissions(Permission.AppointmentsWrite)
  cancelSeries(@Param("id") id: string, @Body() dto: CancelSeriesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.appointments.cancelSeries(id, dto.reason, user, request.ip);
  }

  // Patients can change the time of their own visits. The service limits what they can send.
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateAppointmentDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    this.assertCanWrite(user);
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
