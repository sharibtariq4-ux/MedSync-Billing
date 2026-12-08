// API › Access › organization · HTTP routes (controller) · used by: Admin › Hospital Settings
// What it does: HTTP routes under /api/v1/organization. Each route checks sign-in and permissions, then calls the service.
import { Body, Controller, Get, HttpCode, Patch, Post, Put, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { ExchangeRateDto, UpdateOrganizationDto } from "./dto/update-organization.dto";
import { ExchangeRateService } from "./exchange-rate.service";
import { OrganizationService } from "./organization.service";

@Controller("organization")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.OrganizationManage)
export class OrganizationController {
  constructor(
    private readonly organizations: OrganizationService,
    private readonly rates: ExchangeRateService,
  ) {}

  @Put("exchange-rate")
  setRate(@Body() dto: ExchangeRateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.rates.set(dto.pkrPerUsd, user, request.ip);
  }

  /** Today's rate from a free service. */
  @Post("exchange-rate/refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  refreshRate(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.rates.refresh(user, request.ip);
  }

  @Post("join-code")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  regenerateJoinCode(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.organizations.regenerateJoinCode(user, request.ip);
  }

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.organizations.get(user);
  }

  @Patch()
  update(@Body() dto: UpdateOrganizationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.organizations.update(dto, user, request.ip);
  }
}
