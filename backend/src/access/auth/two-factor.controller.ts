// API › Access › auth · HTTP routes (controller) · used by: all portals (sign-in)
// What it does: The signed-in user's own two-step sign-in settings.
import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { AccessTokenGuard } from "./access-token.guard";
import { AllowWithoutTwoFactor } from "./allow-without-two-factor.decorator";
import { AuthenticatedUser } from "./auth.types";
import { CurrentUser } from "./current-user.decorator";
import { DisableTwoFactorDto, TwoFactorCodeDto } from "./dto/two-factor.dto";
import { Permission } from "./permissions";
import { RequirePermissions } from "./permissions.decorator";
import { PermissionsGuard } from "./permissions.guard";
import { TwoFactorService } from "./two-factor.service";
import { NotInDemo } from "../../platform/common/demo-mode";

const CODE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/** The signed-in user's own two-step sign-in settings. */
@NotInDemo()
@Controller("me/two-factor")
@UseGuards(AccessTokenGuard)
@AllowWithoutTwoFactor()
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.twoFactor.status(user);
  }

  @Post("setup")
  @HttpCode(200)
  setup(@CurrentUser() user: AuthenticatedUser) {
    return this.twoFactor.beginSetup(user);
  }

  @Post("enable")
  @HttpCode(200)
  @Throttle(CODE_LIMIT)
  enable(@Body() dto: TwoFactorCodeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.twoFactor.enable(user, dto.code, request.ip);
  }

  @Post("disable")
  @HttpCode(200)
  @Throttle(CODE_LIMIT)
  disable(@Body() dto: DisableTwoFactorDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.twoFactor.disable(user, dto.password, dto.code, request.ip);
  }

  @Post("recovery-codes")
  @HttpCode(200)
  @Throttle(CODE_LIMIT)
  recoveryCodes(@Body() dto: TwoFactorCodeDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.twoFactor.regenerateRecoveryCodes(user, dto.code, request.ip);
  }
}

/** Administrators reset two-step sign-in for someone who lost their phone and recovery codes. */
@Controller("users")
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class TwoFactorAdminController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Post(":id/reset-two-factor")
  @HttpCode(200)
  @RequirePermissions(Permission.UsersManage)
  reset(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.twoFactor.adminReset(id, user, request.ip);
  }
}
