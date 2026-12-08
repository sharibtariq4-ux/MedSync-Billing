// API › Practice operations › practice · HTTP routes (controller) · used by: all staff portals
// What it does: Locations, rooms and equipment, note templates, treatment plans, reviews, timesheets, patient import.
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { CareService } from "./care.service";
import { OperationsService } from "./operations.service";
import { ResourcesService } from "./resources.service";
import { StaffingService } from "./staffing.service";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: "Use a YYYY-MM-DD date." };

class LocationDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class RoomDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsIn(["ROOM", "EQUIPMENT"]) kind?: string;
  @IsOptional() @IsString() @MaxLength(40) locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(300) notes?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class NoteTemplateDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string | null;
  @IsOptional() @IsString() @MaxLength(500) chiefComplaint?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) clinicalNote?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) assessment?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) plan?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(4) fromLibrary?: string;
}

class GoalDto {
  @IsOptional() @IsString() @MaxLength(40) id?: string;
  @IsString() @MaxLength(500) text!: string;
  @IsOptional() @IsIn(["OPEN", "MET", "DROPPED"]) status?: string;
}

class PlanDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => GoalDto) goals?: GoalDto[];
  @IsOptional() @IsInt() @Min(1) @Max(500) plannedVisits?: number | null;
  @IsOptional() @IsString() @MaxLength(100) frequency?: string | null;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) startDate?: string;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) endDate?: string | null;
  @IsOptional() @IsIn(["ACTIVE", "COMPLETED", "CANCELLED"]) status?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string | null;
  @IsOptional() @IsBoolean() sharedWithPatient?: boolean;
}

class ReviewDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

class ClockOutDto {
  @IsOptional() @IsInt() @Min(0) @Max(600) breakMinutes?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class EditShiftDto {
  @IsOptional() @IsISO8601({ strict: true }) clockIn?: string;
  @IsOptional() @IsISO8601({ strict: true }) clockOut?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(600) breakMinutes?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

class PeriodDto {
  @Matches(DATE, DATE_MESSAGE) from!: string;
  @Matches(DATE, DATE_MESSAGE) to!: string;
}

class ShiftDto {
  @IsString() @MaxLength(40) userId!: string;
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @IsOptional() @IsString() @MaxLength(40) locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

class TimeOffDto {
  @Matches(DATE, DATE_MESSAGE) startDate!: string;
  @Matches(DATE, DATE_MESSAGE) endDate!: string;
  @IsOptional() @IsIn(["VACATION", "SICK", "TRAINING", "OTHER"]) kind?: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class DecideDto {
  @IsIn(["APPROVED", "DENIED"]) status!: "APPROVED" | "DENIED";
  /** The manager's reply, shown to the staff member. */
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class ImportDto {
  @IsString() @MaxLength(10_000_000) csv!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

function requireAny(user: AuthenticatedUser, permissions: Permission[], message: string) {
  if (!permissions.some((permission) => user.permissions.includes(permission))) throw new ForbiddenException(message);
}

class CheckInDto {
  @IsInt() @Min(0) @Max(10) progress!: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class RespondDto {
  @IsOptional() @IsString() @MaxLength(2000) reply?: string;
  @IsOptional() @IsBoolean() handled?: boolean;
}

/** Stage 7d: locations, rooms and equipment, note templates, treatment plans, reviews, timesheets, patient import. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class PracticeController {
  constructor(
    private readonly resources: ResourcesService,
    private readonly care: CareService,
    private readonly operations: OperationsService,
    private readonly staffing: StaffingService,
  ) {}

  /* ---------- Rota, time off, location report ---------- */

  @Get("staff-schedule")
  rota(@Query() query: PeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.staffing.rota(user, query.from, query.to);
  }

  @Post("staff-shifts")
  addShift(@Body() dto: ShiftDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.staffing.addShift(dto, user, request.ip);
  }

  @Delete("staff-shifts/:id")
  removeShift(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.staffing.removeShift(id, user, request.ip);
  }

  @Get("time-off/me")
  myTimeOff(@CurrentUser() user: AuthenticatedUser) {
    return this.staffing.myTimeOff(user);
  }

  @Post("time-off")
  requestTimeOff(@Body() dto: TimeOffDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.staffing.requestTimeOff(dto, user, request.ip);
  }

  @Post("time-off/:id/cancel")
  @HttpCode(200)
  cancelTimeOff(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.staffing.cancelMyTimeOff(id, user);
  }

  @Get("time-off/pending")
  pendingTimeOff(@CurrentUser() user: AuthenticatedUser) {
    return this.staffing.pendingTimeOff(user);
  }

  @Get("time-off/all")
  allTimeOff(@CurrentUser() user: AuthenticatedUser, @Query("status") status?: string) {
    return this.staffing.allTimeOff(user, typeof status === "string" ? status : undefined);
  }

  @Patch("time-off/:id")
  decideTimeOff(@Param("id") id: string, @Body() dto: DecideDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.staffing.decideTimeOff(id, dto.status, user, request.ip, dto.note);
  }

  @Get("reports/locations")
  locationReport(@Query() query: PeriodDto, @CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ReportsOperational, Permission.OrganizationManage], "You do not have access to practice reports.");
    return this.staffing.locationReport(user, query.from, query.to);
  }

  /* ---------- Locations, rooms, equipment ---------- */

  @Get("resources")
  listResources(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.AppointmentsRead, Permission.OrganizationManage], "You do not have access to scheduling resources.");
    return this.resources.list(user);
  }

  @Get("resources/schedule")
  @RequirePermissions(Permission.AppointmentsRead)
  resourceSchedule(@Query("date") date: string, @CurrentUser() user: AuthenticatedUser) {
    return this.resources.schedule(user, date);
  }

  @Post("locations")
  @RequirePermissions(Permission.OrganizationManage)
  createLocation(@Body() dto: LocationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.resources.saveLocation(null, dto, user, request.ip);
  }

  @Patch("locations/:id")
  @RequirePermissions(Permission.OrganizationManage)
  updateLocation(@Param("id") id: string, @Body() dto: LocationDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.resources.saveLocation(id, dto, user, request.ip);
  }

  @Post("rooms")
  @RequirePermissions(Permission.OrganizationManage)
  createRoom(@Body() dto: RoomDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.resources.saveRoom(null, dto, user, request.ip);
  }

  @Patch("rooms/:id")
  @RequirePermissions(Permission.OrganizationManage)
  updateRoom(@Param("id") id: string, @Body() dto: RoomDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.resources.saveRoom(id, dto, user, request.ip);
  }

  /* ---------- Note templates ---------- */

  @Get("note-templates")
  @RequirePermissions(Permission.EncountersRead)
  noteTemplates(@CurrentUser() user: AuthenticatedUser) {
    return this.resources.listNoteTemplates(user).then((templates) => ({ templates, library: this.resources.noteLibrary() }));
  }

  @Post("note-templates")
  createNoteTemplate(@Body() dto: NoteTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.ClinicalWrite, Permission.OrganizationManage], "Only clinicians can manage note templates.");
    return this.resources.saveNoteTemplate(null, dto, user, request.ip);
  }

  @Patch("note-templates/:id")
  updateNoteTemplate(@Param("id") id: string, @Body() dto: NoteTemplateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.ClinicalWrite, Permission.OrganizationManage], "Only clinicians can manage note templates.");
    return this.resources.saveNoteTemplate(id, dto, user, request.ip);
  }

  /* ---------- Treatment plans ---------- */

  @Get("patients/:id/treatment-plans")
  @RequirePermissions(Permission.PatientsRead)
  plans(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.care.plans(id, user);
  }

  @Post("treatment-plans")
  @RequirePermissions(Permission.PatientsRead)
  createPlan(@Body() dto: PlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.care.savePlan(null, dto, user, request.ip);
  }

  @Patch("treatment-plans/:id")
  @RequirePermissions(Permission.PatientsRead)
  updatePlan(@Param("id") id: string, @Body() dto: PlanDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.care.savePlan(id, dto, user, request.ip);
  }

  @Get("portal/treatment-plans")
  @RequirePermissions(Permission.SelfPortal)
  myPlans(@CurrentUser() user: AuthenticatedUser) {
    return this.care.myPlans(user);
  }

  /* ---------- Reviews ---------- */

  @Get("portal/reviews")
  @RequirePermissions(Permission.SelfPortal)
  myReviews(@CurrentUser() user: AuthenticatedUser) {
    return this.care.myReviews(user);
  }

  @Post("portal/reviews/:id")
  @HttpCode(200)
  @RequirePermissions(Permission.SelfPortal)
  submitReview(@Param("id") id: string, @Body() dto: ReviewDto, @CurrentUser() user: AuthenticatedUser) {
    return this.care.submitReview(id, dto, user);
  }

  @Post("portal/treatment-plans/:id/check-ins")
  @RequirePermissions(Permission.SelfPortal)
  checkIn(@Param("id") id: string, @Body() dto: CheckInDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.care.checkIn(id, dto, user, request.ip);
  }

  @Post("reviews/:id/respond")
  @HttpCode(200)
  respond(@Param("id") id: string, @Body() dto: RespondDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    requireAny(user, [Permission.OrganizationManage], "Only administrators can reply to patient ratings.");
    return this.care.respondToReview(id, dto, user, request.ip);
  }

  @Get("reviews/summary")
  reviewSummary(@CurrentUser() user: AuthenticatedUser) {
    requireAny(user, [Permission.ReportsOperational, Permission.OrganizationManage], "You do not have access to patient ratings.");
    return this.care.reviewSummary(user);
  }

  /* ---------- Timesheets ---------- */

  @Get("timesheets/me")
  myTimesheet(@CurrentUser() user: AuthenticatedUser) {
    return this.operations.myTimesheet(user);
  }

  @Post("timesheets/clock-in")
  @HttpCode(200)
  clockIn(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.operations.clockIn(user, request.ip);
  }

  @Post("timesheets/clock-out")
  @HttpCode(200)
  clockOut(@Body() dto: ClockOutDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.operations.clockOut(user, dto, request.ip);
  }

  @Get("timesheets")
  @RequirePermissions(Permission.UsersManage)
  timesheetReport(@Query() query: PeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.operations.report(user, query.from, query.to);
  }

  @Patch("timesheets/:id")
  @RequirePermissions(Permission.UsersManage)
  editShift(@Param("id") id: string, @Body() dto: EditShiftDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.operations.editShift(id, dto, user, request.ip);
  }

  /* ---------- Patient import ---------- */

  @Post("patients/import")
  @HttpCode(200)
  @RequirePermissions(Permission.PatientsRead)
  importPatients(@Body() dto: ImportDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.operations.importPatients(dto.csv, dto.dryRun ?? true, user, request.ip);
  }
}
