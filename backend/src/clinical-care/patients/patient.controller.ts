// API › Clinical care › patients · HTTP routes (controller) · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)
// What it does: HTTP routes under /api/v1/patients. Each route checks sign-in and permissions, then calls the service.
import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import { Request } from "express";
import { PatientChartService } from "./patient-chart.service";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Roles } from "../../access/auth/roles.decorator";
import { RolesGuard } from "../../access/auth/roles.guard";
import { CreatePatientDto } from "./dto/create-patient.dto";
import { UpdatePatientDto } from "./dto/update-patient.dto";
import { PatientService } from "./patient.service";

@Controller("patients")
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(
  UserRole.ADMIN,
  UserRole.DOCTOR,
  UserRole.PATIENT,
  UserRole.RECEPTIONIST,
  UserRole.BILLING_SPECIALIST,
)
export class PatientController {
  constructor(
    private readonly patients: PatientService,
    private readonly charts: PatientChartService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query("after") after?: string) {
    return this.patients.list(user, typeof after === "string" && after ? after : undefined);
  }

  /** Before ":id", so "export" isn't read as a patient id. */
  @Get("export")
  @Roles(UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  export(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.charts.export(user, request.ip);
  }

  @Get(":id")
  getById(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.patients.getById(id, user);
  }

  @Get(":id/chart")
  @Roles(UserRole.DOCTOR, UserRole.BILLING_SPECIALIST)
  chart(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.charts.chart(id, user, request.ip);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  create(@Body() dto: CreatePatientDto, @CurrentUser() user: AuthenticatedUser) {
    return this.patients.create(dto, user);
  }

  @Patch(":id")
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  update(
    @Param("id") id: string,
    @Body() dto: UpdatePatientDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.patients.update(id, dto, user);
  }
}