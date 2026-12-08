// API › Platform › automation · module wiring · used by: Admin › Automations
// What it does: Connects the automation module's parts and holds its HTTP routes under /api/v1/automations.
import { PracticeModule } from "../../practice-operations/practice/practice.module";
import { SalesModule } from "../../revenue-cycle/sales/sales.module";
import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { IsBoolean, IsIn, IsOptional } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { BillingModule } from "../../revenue-cycle/billing/billing.module";
import { CasesModule } from "../../practice-operations/cases/cases.controller";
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
