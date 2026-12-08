// API › Practice operations › business · HTTP routes (controller) · used by: Admin and staff (practice growth, tasks)
// What it does: Staff tasks, commissions, referral sources and retention.
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards, DefaultValuePipe } from "@nestjs/common";
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, MaxLength } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { CompensationService } from "./compensation.service";
import { GrowthService } from "./growth.service";
import { TasksService } from "./tasks.service";

class TaskDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) details?: string | null;
  @IsOptional() @IsString() @MaxLength(40) assigneeId?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string | null;
  @IsOptional() @IsString() @MaxLength(10) dueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(10) priority?: string;
}

class TaskStatusDto {
  @IsIn(["OPEN", "DONE"]) status!: "OPEN" | "DONE";
}

class PlanDto {
  @IsOptional() @IsNumber() servicePercent?: number;
  @IsOptional() @IsIn(["COLLECTED", "BILLED"]) serviceBasis?: string;
  @IsOptional() @IsNumber() perVisitAmount?: number;
  @IsOptional() @IsNumber() productPercent?: number;
  @IsOptional() @IsNumber() packagePercent?: number;
}

class SourcesDto {
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(60, { each: true }) sources!: string[];
}

/** Stage 7i: staff tasks, commissions, referral sources and retention. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class BusinessController {
  constructor(
    private readonly tasks: TasksService,
    private readonly compensation: CompensationService,
    private readonly growth: GrowthService,
  ) {}

  /* ---------- Staff tasks (any staff member) ---------- */

  @Get("tasks")
  listTasks(@CurrentUser() user: AuthenticatedUser, @Query("scope") scope?: string, @Query("status") status?: string) {
    return this.tasks.list(user, scope || "mine", status || "OPEN");
  }

  @Get("tasks/assignees")
  taskAssignees(@CurrentUser() user: AuthenticatedUser) {
    return this.tasks.assignees(user);
  }

  @Post("tasks")
  createTask(@Body() dto: TaskDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tasks.create(dto, user, request.ip);
  }

  @Patch("tasks/:id")
  updateTask(@Param("id") id: string, @Body() dto: TaskDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tasks.update(id, dto, user, request.ip);
  }

  @Post("tasks/:id/status")
  taskStatus(@Param("id") id: string, @Body() dto: TaskStatusDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tasks.setStatus(id, dto.status, user, request.ip);
  }

  @Delete("tasks/:id")
  removeTask(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.tasks.remove(id, user, request.ip);
  }

  @Get("patients/:id/tasks")
  @RequirePermissions(Permission.PatientsRead)
  patientTasks(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.tasks.forPatient(id, user);
  }

  /* ---------- Commissions ---------- */

  @Get("compensation/plans")
  @RequirePermissions(Permission.UsersManage)
  plans(@CurrentUser() user: AuthenticatedUser) {
    return this.compensation.plans(user);
  }

  @Put("compensation/plans/:userId")
  @RequirePermissions(Permission.UsersManage)
  savePlan(@Param("userId") userId: string, @Body() dto: PlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.compensation.savePlan(userId, dto, user, request.ip);
  }

  @Delete("compensation/plans/:userId")
  @RequirePermissions(Permission.UsersManage)
  removePlan(@Param("userId") userId: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.compensation.removePlan(userId, user, request.ip);
  }

  @Get("compensation/report")
  @RequirePermissions(Permission.UsersManage, Permission.ReportsFinancial)
  compensationReport(@CurrentUser() user: AuthenticatedUser, @Query("from") from: string, @Query("to") to: string) {
    return this.compensation.report(user, from, to);
  }

  @Get("compensation/me")
  myEarnings(@CurrentUser() user: AuthenticatedUser, @Query("from") from: string, @Query("to") to: string) {
    if (user.role === "PATIENT") return { from, to, hasPlan: false, row: null };
    return this.compensation.mine(user, from, to);
  }

  /* ---------- Referral sources and growth reports ---------- */

  @Get("referral-sources")
  @RequirePermissions(Permission.PatientsRead)
  referralSources(@CurrentUser() user: AuthenticatedUser) {
    return this.growth.sources(user);
  }

  @Put("referral-sources")
  @RequirePermissions(Permission.OrganizationManage)
  saveReferralSources(@Body() dto: SourcesDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.growth.saveSources(dto.sources, user, request.ip);
  }

  @Get("reports/referrals")
  @RequirePermissions(Permission.ReportsOperational)
  referralReport(@CurrentUser() user: AuthenticatedUser, @Query("from") from: string, @Query("to") to: string) {
    return this.growth.referralReport(user, from, to);
  }

  @Get("reports/retention")
  @RequirePermissions(Permission.ReportsOperational, Permission.PatientsRead)
  retentionReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query("from") from: string,
    @Query("to") to: string,
    @Query("lapsedDays", new DefaultValuePipe(90), ParseIntPipe) lapsedDays: number,
  ) {
    return this.growth.retentionReport(user, from, to, lapsedDays);
  }
}
