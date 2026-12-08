// API › Front desk › providers · HTTP routes (controller) · used by: Receptionist, Doctor and Admin
// What it does: HTTP routes under /api/v1/providers. Each route checks sign-in and permissions, then calls the service.
import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import {
  AvailabilityQueryDto,
  CreateProviderDto,
  LicenseVerificationDto,
  LinkProviderUserDto,
  UpdateProviderDto,
  UpdateScheduleDto,
} from "./dto/provider.dto";
import { ProviderService } from "./provider.service";

@Controller("providers")
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class ProviderController {
  constructor(private readonly providers: ProviderService) {}

  @Get()
  @RequirePermissions(Permission.ProvidersRead)
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.providers.list(user);
  }

  /** Booking directory for anyone who can book (patients included); no contact or license data. */
  @Get("bookable")
  bookable(@CurrentUser() user: AuthenticatedUser) {
    return this.providers.bookable(user);
  }

  @Get(":id")
  @RequirePermissions(Permission.ProvidersRead)
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.providers.get(id, user);
  }

  /** Free slots only; never reveals who holds the booked times. */
  @Get(":id/availability")
  availability(@Param("id") id: string, @Query() query: AvailabilityQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.providers.availability(id, query.date, user, query.visitType, query.extraMinutes ?? 0);
  }

  @Post()
  @RequirePermissions(Permission.ProvidersManage)
  create(@Body() dto: CreateProviderDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.providers.create(dto, user, request.ip);
  }

  @Patch(":id")
  @RequirePermissions(Permission.ProvidersManage)
  update(@Param("id") id: string, @Body() dto: UpdateProviderDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.providers.update(id, dto, user, request.ip);
  }

  /** providers.manage, or a doctor editing their own linked record (checked in the service). */
  @Put(":id/schedule")
  updateSchedule(@Param("id") id: string, @Body() dto: UpdateScheduleDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.providers.updateSchedule(id, dto, user, request.ip);
  }

  @Put(":id/user")
  @RequirePermissions(Permission.ProvidersManage)
  linkUser(@Param("id") id: string, @Body() dto: LinkProviderUserDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.providers.linkUser(id, dto.userId, user, request.ip);
  }

  @Put(":id/license-verification")
  @RequirePermissions(Permission.ProvidersManage)
  setLicenseVerification(@Param("id") id: string, @Body() dto: LicenseVerificationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.providers.setLicenseVerification(id, dto, user, request.ip);
  }
}
