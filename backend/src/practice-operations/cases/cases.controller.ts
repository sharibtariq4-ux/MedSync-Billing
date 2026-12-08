// API › Practice operations › cases · HTTP routes (controller) · used by: Doctor, Receptionist, Biller and Admin
// What it does: Cases and their workflows.
import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { AfterDto } from "../../platform/common/paging";
import { CASE_PRIORITIES, CASE_STATUSES, CASE_TYPE_KEYS, CasesService, type CaseType } from "./cases.service";
import { CustomReportsService, DATASET_KEYS, OPERATORS, PERIODS } from "./custom-reports.service";

const DATE = /^(\d{4}-\d{2}-\d{2})?$/;

class ListCasesDto extends AfterDto {
  @IsOptional() @IsIn(["ACTIVE", "ALL", ...CASE_STATUSES]) status?: string;
  @IsOptional() @Transform(({ value }) => value === "true") @IsBoolean() mine?: boolean;
  @IsOptional() @IsIn(CASE_TYPE_KEYS) type?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
}
class CreateCaseDto {
  @IsString() @MaxLength(40) patientId!: string;
  @IsIn(CASE_TYPE_KEYS) type!: CaseType;
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) summary?: string;
  @IsOptional() @IsIn(CASE_PRIORITIES) priority?: string;
  @IsString() @MaxLength(40) ownerId!: string;
  @IsOptional() @Matches(DATE) dueDate?: string;
  @IsOptional() @IsString() @MaxLength(40) workflowId?: string;
}
class UpdateCaseDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) summary?: string;
  @IsOptional() @IsIn(CASE_PRIORITIES) priority?: string;
  @IsOptional() @IsString() @MaxLength(40) ownerId?: string;
  @IsOptional() @Matches(DATE) dueDate?: string;
  @IsOptional() @IsIn(CASE_STATUSES) status?: string;
  @IsOptional() @IsString() @MaxLength(2000) outcome?: string;
}
class AddStepDto {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @Matches(DATE) dueDate?: string;
}
class StepStatusDto {
  @IsIn(["OPEN", "DONE", "SKIPPED"]) status!: "OPEN" | "DONE" | "SKIPPED";
}
class NoteDto {
  @IsString() @MaxLength(5000) body!: string;
}
class WorkflowStepDto {
  @IsString() @MaxLength(200) title!: string;
  @IsInt() @Min(0) @Max(730) dueDays!: number;
}
class WorkflowDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(CASE_TYPE_KEYS) type!: CaseType;
  @IsBoolean() active!: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => WorkflowStepDto) steps!: WorkflowStepDto[];
}

/** Stage 8c: cases and their workflows. */
@Controller("cases")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.PatientsRead)
export class CasesController {
  constructor(private readonly cases: CasesService) {}

  @Get()
  list(@Query() query: ListCasesDto, @CurrentUser() user: AuthenticatedUser) {
    return this.cases.list(user, query);
  }

  @Get("options")
  options(@CurrentUser() user: AuthenticatedUser) {
    return this.cases.options(user);
  }

  @Post("workflows")
  createWorkflow(@Body() dto: WorkflowDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.saveWorkflow(null, dto, user, request.ip);
  }

  @Put("workflows/:id")
  updateWorkflow(@Param("id") id: string, @Body() dto: WorkflowDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.saveWorkflow(id, dto, user, request.ip);
  }

  @Post()
  create(@Body() dto: CreateCaseDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.create(dto, user, request.ip);
  }

  @Get(":id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.cases.get(id, user);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateCaseDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.update(id, dto, user, request.ip);
  }

  @Post(":id/steps")
  addStep(@Param("id") id: string, @Body() dto: AddStepDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.addStep(id, dto, user, request.ip);
  }

  @Post(":id/steps/:stepId")
  @HttpCode(200)
  setStep(@Param("id") id: string, @Param("stepId") stepId: string, @Body() dto: StepStatusDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.setStep(id, stepId, dto.status, user, request.ip);
  }

  @Post(":id/notes")
  addNote(@Param("id") id: string, @Body() dto: NoteDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.cases.addNote(id, dto.body, user, request.ip);
  }
}

class ReportFilterDto {
  @IsString() @MaxLength(40) column!: string;
  @IsIn(OPERATORS) operator!: (typeof OPERATORS)[number];
  @IsString() @MaxLength(200) value!: string;
}
class ReportConfigDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) columns!: string[];
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ReportFilterDto) filters!: ReportFilterDto[];
  @IsOptional() @IsString() @MaxLength(40) groupBy?: string;
  @IsIn(PERIODS) period!: (typeof PERIODS)[number];
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}
class RunReportDto {
  @IsIn(DATASET_KEYS) dataset!: string;
  @ValidateNested() @Type(() => ReportConfigDto) config!: ReportConfigDto;
}
class SaveReportDto extends RunReportDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(["NONE", "WEEKLY", "MONTHLY"]) reminder!: string;
}

/** Stage 8c: custom reports. */
@Controller("custom-reports")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.ReportsFinancial)
export class CustomReportsController {
  constructor(private readonly reports: CustomReportsService) {}

  @Get()
  options(@CurrentUser() user: AuthenticatedUser) {
    return this.reports.options(user);
  }

  @Post("run")
  @HttpCode(200)
  run(@Body() dto: RunReportDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.reports.run(dto.dataset, dto.config, user, request.ip);
  }

  @Post()
  create(@Body() dto: SaveReportDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.reports.save(null, dto, user, request.ip);
  }

  @Put(":id")
  update(@Param("id") id: string, @Body() dto: SaveReportDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.reports.save(id, dto, user, request.ip);
  }

  @Delete(":id")
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.reports.remove(id, user, request.ip);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [CasesController, CustomReportsController],
  providers: [CasesService, CustomReportsService],
  // Run by the automations.
  exports: [CasesService, CustomReportsService],
})
export class CasesModule {}
