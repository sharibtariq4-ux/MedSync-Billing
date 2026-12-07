import { Body, Controller, Get, Headers, HttpCode, Module, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthModule } from "../auth/auth.module";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { MeetingService } from "./meeting.service";
import { PatientUpdateService } from "./patient-update.service";
import { QUEUE_STATUSES, QueueService, type QueueStatus } from "./queue.service";
import { ReminderService } from "./reminder.service";

const ID = /^[A-Za-z0-9_-]{1,40}$/;

class AddToQueueDto {
  @Matches(ID) patientId!: string;
  @IsOptional() @Matches(ID) providerId?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

class UpdateQueueDto {
  @IsOptional() @IsIn(QUEUE_STATUSES) status?: QueueStatus;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
  @IsOptional() @IsString() @MaxLength(40) providerId?: string | null;
}

class CallNextDto {
  /** A doctor's line; "" for the general line; left out for whoever is first. */
  @IsOptional() @IsString() @MaxLength(40) providerId?: string | null;
}

class MoveDto {
  @IsIn(["up", "down", "top"]) direction!: "up" | "down" | "top";
}

class InviteDto {
  /** Left out for the hospital's own link (for the desk or a poster). */
  @IsOptional() @Matches(ID) patientId?: string | null;
}

class JoinQueueDto {
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Enter your date of birth." }) dateOfBirth!: string;
  @IsString() @MinLength(3) @MaxLength(30) patientId!: string;
}

class MeetingDto {
  @Matches(ID) patientId!: string;
  @Matches(ID) providerId!: string;
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsOptional() @IsInt() @Min(10) @Max(180) durationMinutes?: number;
  @IsIn(["AUDIO", "VIDEO"]) mode!: "AUDIO" | "VIDEO";
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

class CallDto {
  @IsIn(["PATIENT", "DOCTOR"]) with!: "PATIENT" | "DOCTOR";
  @IsOptional() @Matches(ID) patientId?: string;
  @IsOptional() @Matches(ID) providerId?: string;
  @IsIn(["AUDIO", "VIDEO"]) mode!: "AUDIO" | "VIDEO";
}

class PatientUpdateDto {
  @IsString() @MinLength(2) @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
}

/** Stage 16: today's waiting-room queue, online meetings and calls, and updates to patients. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class FrontDeskController {
  constructor(
    private readonly queue: QueueService,
    private readonly meetings: MeetingService,
    private readonly updates: PatientUpdateService,
  ) {}

  @Get("queue")
  list(@CurrentUser() user: AuthenticatedUser, @Query("date") date?: string) {
    return this.queue.list(user, typeof date === "string" ? date : undefined);
  }

  @Get("queue/me")
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.queue.mine(user);
  }

  @Post("queue")
  add(@Body() dto: AddToQueueDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.queue.add(dto, user, request.ip);
  }

  @Post("queue/call-next")
  @HttpCode(200)
  callNext(@Body() dto: CallNextDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.queue.callNext(dto, user, request.ip);
  }

  @Post("queue/links")
  createInvite(@Body() dto: InviteDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.queue.createInvite(dto, user, request.ip);
  }

  @Patch("queue/:id")
  update(@Param("id") id: string, @Body() dto: UpdateQueueDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.queue.update(id, dto, user, request.ip);
  }

  @Post("queue/:id/move")
  @HttpCode(200)
  move(@Param("id") id: string, @Body() dto: MoveDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.queue.move(id, dto.direction, user, request.ip);
  }

  @Get("meetings")
  meetingsList(@CurrentUser() user: AuthenticatedUser, @Query("scope") scope?: string) {
    return this.meetings.list(user, scope === "past" ? "past" : "upcoming");
  }

  @Post("meetings")
  createMeeting(@Body() dto: MeetingDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.meetings.create(dto, user, request.ip);
  }

  @Post("meetings/call")
  startCall(@Body() dto: CallDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.meetings.startCall(dto, user, request.ip);
  }

  @Post("meetings/:id/join")
  @HttpCode(200)
  join(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.meetings.join(id, user, request.ip);
  }

  @Post("meetings/:id/cancel")
  @HttpCode(200)
  cancel(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.meetings.cancel(id, user, request.ip);
  }

  @Post("patients/:id/updates")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  sendUpdate(@Param("id") id: string, @Body() dto: PatientUpdateDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.updates.send(id, dto, user, request.ip);
  }
}

/**
 * Public waiting-list endpoints for patients' phones. The link's secret (from after the # in the
 * address) comes in a header, so it never appears in a URL or a server log.
 */
@Controller("queue/public")
export class PublicQueueController {
  constructor(private readonly queue: QueueService) {}

  @Get("link")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  info(@Headers("x-queue-link") token: string | undefined) {
    return this.queue.inviteInfo(token);
  }

  @Post("join")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  join(@Headers("x-queue-link") token: string | undefined, @Body() dto: JoinQueueDto) {
    return this.queue.join(token, dto);
  }

  @Get("status")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  status(@Headers("x-queue-status") token: string | undefined) {
    return this.queue.status(token);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [FrontDeskController, PublicQueueController],
  providers: [QueueService, MeetingService, ReminderService, PatientUpdateService],
  exports: [QueueService],
})
export class FrontDeskModule {}
