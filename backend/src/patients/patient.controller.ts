import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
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
  constructor(private readonly patients: PatientService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query("after") after?: string) {
    return this.patients.list(user, typeof after === "string" && after ? after : undefined);
  }

  @Get(":id")
  getById(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.patients.getById(id, user);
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