import { PracticeModule } from "../practice/practice.module";
import { SalesModule } from "../sales/sales.module";
import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { IsBoolean, IsIn, IsOptional } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthModule } from "../auth/auth.module";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { BillingModule } from "../billing/billing.module";
import { CasesModule } from "../cases/cases.controller";
import { AutomationService } from "./automation.service";
import { AUTOMATION_KEYS } from "./automations";

export class AutomationSettingDto {
  @IsBoolean() enabled!: boolean;
}

export class AutomationHistoryDto {
  @IsOptional() @IsIn(AUTOMATION_KEYS) key?: string;
}

/** Administrators turn automations on or off, run them by hand, and review their runs. */
@Controller("automations")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.OrganizationManage)
export class AutomationController {
  constructor(private readonly automations: AutomationService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.automations.list(user);
  }

  @Get("runs")
  history(@Query() query: AutomationHistoryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.automations.history(user, query.key);
  }

  @Patch(":key")
  setEnabled(@Param("key") key: string, @Body() dto: AutomationSettingDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.automations.setEnabled(key, dto.enabled, user, request.ip);
  }

  @Post(":key/run")
  @HttpCode(200)
  run(@Param("key") key: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.automations.runNow(key, user, request.ip);
  }
}

@Module({
  imports: [ScheduleModule.forRoot(), AuthModule, BillingModule, PracticeModule, SalesModule, CasesModule],
  controllers: [AutomationController],
  providers: [AutomationService],
})
export class AutomationModule {}
