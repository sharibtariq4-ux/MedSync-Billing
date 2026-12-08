// API › Practice operations › operations · module wiring · used by: Admin and staff (time clock, time off, rooms)
// What it does: Connects the operations module's parts and holds its HTTP routes under /api/v1/eligibility, /api/v1.
import { BadRequestException, Body, Controller, Get, HttpCode, Module, Param, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { Request, Response } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { DataService } from "./data.service";
import { EXPORT_DATASETS, ExportDataset, RecordEligibilityDto } from "./dto/operations.dto";
import { EligibilityService } from "./eligibility.service";
import { PlatformService } from "./platform.service";
import { PatientMergeService } from "../../clinical-care/patients/patient-merge.service";
import { IsString, MaxLength } from "class-validator";

class TestSmsDto {
  @IsString() @MaxLength(30) phone!: string;
}

class MergePatientsDto {
  @IsString() @MaxLength(40) keepId!: string;
  @IsString() @MaxLength(40) duplicateId!: string;
}

@Controller("eligibility")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.PatientsRead)
export class EligibilityController {
  constructor(private readonly eligibility: EligibilityService) {}

  @Get("worklist")
  worklist(@CurrentUser() user: AuthenticatedUser) {
    return this.eligibility.worklist(user);
  }

  @Get("policies/:policyId")
  history(@Param("policyId") policyId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.eligibility.history(policyId, user);
  }

  @Post("checks")
  @RequirePermissions(Permission.PatientsRead, Permission.PatientsWrite)
  record(@Body() dto: RecordEligibilityDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.eligibility.record(dto, user, request.ip);
  }
}

@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly data: DataService,
    private readonly merges: PatientMergeService,
  ) {}

  @Get("integrations")
  @RequirePermissions(Permission.IntegrationsManage)
  integrations(@CurrentUser() user: AuthenticatedUser) {
    return this.platform.integrations(user);
  }

  @Post("integrations/email/test")
  @HttpCode(200)
  @RequirePermissions(Permission.IntegrationsManage)
  testEmail(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.platform.sendTestEmail(user, request.ip);
  }

  @Post("integrations/sms/test")
  @HttpCode(200)
  @RequirePermissions(Permission.IntegrationsManage)
  testSms(@Body() body: TestSmsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.platform.sendTestSms(user, body.phone, request.ip);
  }

  @Get("system/status")
  @RequirePermissions(Permission.SystemMonitor)
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.platform.systemStatus(user);
  }

  @Get("data/duplicates")
  @RequirePermissions(Permission.OrganizationManage, Permission.PatientsRead)
  duplicates(@CurrentUser() user: AuthenticatedUser) {
    return this.data.duplicates(user);
  }

  /** What merging two charts would move, and anything that prevents it. */
  @Get("data/merge-preview")
  @RequirePermissions(Permission.OrganizationManage, Permission.PatientsWrite)
  mergePreview(@Query("keep") keep: string, @Query("duplicate") duplicate: string, @CurrentUser() user: AuthenticatedUser) {
    return this.merges.preview(String(keep ?? ""), String(duplicate ?? ""), user);
  }

  @Post("data/merge")
  @HttpCode(200)
  @RequirePermissions(Permission.OrganizationManage, Permission.PatientsWrite)
  merge(@Body() dto: MergePatientsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.merges.merge(dto.keepId, dto.duplicateId, user, request.ip);
  }

  /** CSV download; no-store so exports aren't cached by the browser or proxies. */
  @Get("data/export/:dataset")
  @RequirePermissions(Permission.OrganizationManage, Permission.PatientsRead)
  async export(@Param("dataset") dataset: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request, @Res() response: Response) {
    if (!(EXPORT_DATASETS as readonly string[]).includes(dataset)) throw new BadRequestException("Unknown dataset.");
    const file = await this.data.export(dataset as ExportDataset, user, request.ip);
    response
      .status(200)
      .setHeader("Content-Type", "text/csv; charset=utf-8")
      .setHeader("Content-Disposition", `attachment; filename="${file.filename}"`)
      .setHeader("Cache-Control", "no-store")
      .send(`﻿${file.body}`);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [EligibilityController, PlatformController],
  providers: [EligibilityService, PlatformService, DataService, PatientMergeService],
  // Read by MedBot tools (Stage 5), which call it with the signed-in user.
  exports: [PlatformService, EligibilityService],
})
export class OperationsModule {}
