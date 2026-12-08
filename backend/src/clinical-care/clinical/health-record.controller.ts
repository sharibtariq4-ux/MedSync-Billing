// API › Clinical care › clinical · HTTP routes (controller) · used by: Doctor and Patient (health record)
// What it does: Structured health record, lab orders, record downloads and disclosures.
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, Res, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from "class-validator";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { HealthRecordService, ITEM_KINDS, type ItemKind } from "./health-record.service";

const DATE = /^(\d{4}-\d{2}-\d{2})?$/;

class ItemDto {
  @IsOptional() @IsIn(ITEM_KINDS) kind?: ItemKind;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(20) status?: string;
  @IsOptional() @IsString() @MaxLength(20) code?: string | null;
  @IsOptional() @IsIn(["", "MILD", "MODERATE", "SEVERE"]) severity?: string | null;
  @IsOptional() @IsString() @MaxLength(300) reaction?: string | null;
  @IsOptional() @IsString() @MaxLength(100) dose?: string | null;
  @IsOptional() @IsString() @MaxLength(60) route?: string | null;
  @IsOptional() @IsString() @MaxLength(100) frequency?: string | null;
  @IsOptional() @IsString() @MaxLength(120) prescriber?: string | null;
  @IsOptional() @IsString() @MaxLength(60) lotNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(120) manufacturer?: string | null;
  @IsOptional() @IsString() @MaxLength(60) site?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional() @Matches(DATE) startDate?: string | null;
  @IsOptional() @Matches(DATE) endDate?: string | null;
  @IsOptional() @IsBoolean() confirmWarnings?: boolean;
}

class LabDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(120, { each: true }) tests!: string[];
  @IsOptional() @IsString() @MaxLength(120) labName?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @Matches(/^[A-Za-z]\d[\dA-Za-z](\.?[\dA-Za-z]{1,4})?$/, { each: true, message: "Enter ICD-10 codes like E11.9." }) diagnosisCodes?: string[];
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
}

class LabResultDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(120) value!: string;
  @IsOptional() @IsString() @MaxLength(40) unit?: string;
  @IsOptional() @IsString() @MaxLength(80) range?: string;
  @IsIn(["NORMAL", "LOW", "HIGH", "ABNORMAL"]) flag!: "NORMAL" | "LOW" | "HIGH" | "ABNORMAL";
}

class LabResultsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LabResultDto) results!: LabResultDto[];
}

class LabReviewDto {
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsBoolean() share!: boolean;
}

class LabShareDto {
  @IsBoolean() share!: boolean;
}

class ReasonDto {
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

class DisclosureDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) disclosedOn!: string;
  @IsString() @MinLength(2) @MaxLength(200) recipient!: string;
  @IsOptional() @IsString() @MaxLength(300) recipientAddress?: string;
  @IsString() @MinLength(2) @MaxLength(500) purpose!: string;
  @IsString() @MinLength(2) @MaxLength(1000) description!: string;
}

class MyDetailsDto {
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(40) region?: string;
  @IsOptional() @IsString() @MaxLength(15) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(120) emergencyContactName?: string;
  @IsOptional() @IsString() @MaxLength(60) emergencyContactRelationship?: string;
  @IsOptional() @IsString() @MaxLength(30) emergencyContactPhone?: string;
  @IsOptional() @IsBoolean() smsOptIn?: boolean;
}

/** Stage 8a: structured health record, lab orders, record downloads and disclosures. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class HealthRecordController {
  constructor(private readonly records: HealthRecordService) {}

  @Get("patients/:id/health-items")
  @RequirePermissions(Permission.ClinicalRead)
  items(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.records.items(id, user);
  }

  @Post("patients/:id/health-items")
  @RequirePermissions(Permission.ClinicalWrite)
  addItem(@Param("id") id: string, @Body() dto: ItemDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.saveItem(id, null, dto, user, request.ip);
  }

  @Patch("patients/:id/health-items/:itemId")
  @RequirePermissions(Permission.ClinicalWrite)
  updateItem(@Param("id") id: string, @Param("itemId") itemId: string, @Body() dto: ItemDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.saveItem(id, itemId, dto, user, request.ip);
  }

  @Get("patients/:id/labs")
  @RequirePermissions(Permission.ClinicalRead)
  labs(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.records.labs(id, user);
  }

  @Post("patients/:id/labs")
  @RequirePermissions(Permission.ClinicalWrite)
  order(@Param("id") id: string, @Body() dto: LabDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.createLab(id, dto, user, request.ip);
  }

  @Post("labs/:id/collect")
  @HttpCode(200)
  @RequirePermissions(Permission.ClinicalWrite)
  collect(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.collectLab(id, user, request.ip);
  }

  @Post("labs/:id/results")
  @HttpCode(200)
  @RequirePermissions(Permission.ClinicalWrite)
  results(@Param("id") id: string, @Body() dto: LabResultsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.saveResults(id, dto.results, user, request.ip);
  }

  @Post("labs/:id/review")
  @HttpCode(200)
  @RequirePermissions(Permission.ClinicalWrite)
  review(@Param("id") id: string, @Body() dto: LabReviewDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.reviewLab(id, dto, user, request.ip);
  }

  @Post("labs/:id/share")
  @HttpCode(200)
  @RequirePermissions(Permission.ClinicalWrite)
  share(@Param("id") id: string, @Body() dto: LabShareDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.shareLab(id, dto.share, user, request.ip);
  }

  @Post("labs/:id/cancel")
  @HttpCode(200)
  @RequirePermissions(Permission.ClinicalWrite)
  cancel(@Param("id") id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.cancelLab(id, dto.reason, user, request.ip);
  }

  @Get("patients/:id/record-download")
  @RequirePermissions(Permission.ClinicalRead)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async download(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request, @Res() response: Response) {
    this.send(response, await this.records.download(id, user, request.ip));
  }

  /* ---------- Disclosures (front desk and administrators also send records) ---------- */

  @Get("patients/:id/disclosures")
  @RequirePermissions(Permission.PatientsRead)
  disclosures(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.records.disclosures(id, user);
  }

  @Post("patients/:id/disclosures")
  @RequirePermissions(Permission.PatientsRead)
  addDisclosure(@Param("id") id: string, @Body() dto: DisclosureDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.addDisclosure(id, dto, user, request.ip);
  }

  @Post("disclosures/:id/void")
  @HttpCode(200)
  @RequirePermissions(Permission.PatientsRead)
  voidDisclosure(@Param("id") id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.voidDisclosure(id, dto.reason, user, request.ip);
  }

  /* ---------- Patient portal ---------- */

  @Get("portal/health-record")
  @RequirePermissions(Permission.SelfPortal)
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.records.mine(user);
  }

  @Patch("portal/health-record/details")
  @RequirePermissions(Permission.SelfPortal)
  updateMine(@Body() dto: MyDetailsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.records.updateMine(dto, user, request.ip);
  }

  @Get("portal/health-record/download")
  @RequirePermissions(Permission.SelfPortal)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async downloadMine(@CurrentUser() user: AuthenticatedUser, @Req() request: Request, @Res() response: Response) {
    this.send(response, await this.records.download(null, user, request.ip));
  }

  private send(response: Response, file: { filename: string; body: string }) {
    response
      .status(200)
      .setHeader("Content-Type", "application/fhir+json; charset=utf-8")
      .setHeader("Content-Disposition", `attachment; filename="${file.filename}"`)
      .setHeader("Cache-Control", "no-store")
      .send(file.body);
  }
}
