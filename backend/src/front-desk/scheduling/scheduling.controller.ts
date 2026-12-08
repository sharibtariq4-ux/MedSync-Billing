// API › Front desk › scheduling · HTTP routes (controller) · used by: Receptionist, Doctor and Admin
// What it does: Scheduling rules, kiosks and calendar links (signed-in).
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, NotFoundException, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsArray, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { SchedulingService } from "./scheduling.service";

class SettingsDto {
  @IsOptional() @IsObject() rules?: Record<string, unknown>;
  @IsOptional() @IsArray() addOns?: unknown[];
  @IsOptional() @IsInt() @Min(1) @Max(365) onlineBookingDays?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(300_000) noShowFee?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(300_000) lateCancelFee?: number | null;
  @IsOptional() @IsInt() @Min(5) @Max(240) idleTimeoutMinutes?: number;
}

class KioskDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
}

class CheckInDto {
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Enter your date of birth." }) dateOfBirth!: string;
}

/** Stage 7g: scheduling rules, kiosks and calendar links (signed-in). */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get("scheduling-settings")
  settings(@CurrentUser() user: AuthenticatedUser) {
    return this.scheduling.settings(user);
  }

  @Patch("scheduling-settings")
  updateSettings(@Body() dto: SettingsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.scheduling.updateSettings(dto, user, request.ip);
  }

  @Get("kiosk-devices")
  kiosks(@CurrentUser() user: AuthenticatedUser) {
    return this.scheduling.listKiosks(user);
  }

  @Post("kiosk-devices")
  createKiosk(@Body() dto: KioskDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.scheduling.createKiosk(dto.name, user, request.ip);
  }

  @Delete("kiosk-devices/:id")
  revokeKiosk(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.scheduling.revokeKiosk(id, user, request.ip);
  }

  @Get("calendar-feed")
  feedStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.scheduling.feedStatus(user);
  }

  @Post("calendar-feed")
  rotateFeed(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.scheduling.rotateFeed(user, request.ip);
  }

  @Delete("calendar-feed")
  deleteFeed(@CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.scheduling.deleteFeed(user, request.ip);
  }
}

/**
 * Public endpoints authenticated by a secret in the link instead of a session:
 * the check-in kiosk (token in a header) and calendar feeds (token in the URL).
 */
@Controller()
export class PublicSchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get("kiosk/info")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  kioskInfo(@Headers("x-kiosk-token") token: string | undefined) {
    return this.scheduling.kioskInfo(token);
  }

  @Post("kiosk/check-in")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  checkIn(@Headers("x-kiosk-token") token: string | undefined, @Body() dto: CheckInDto) {
    return this.scheduling.kioskCheckIn(token, dto);
  }

  @Get("calendar/:file")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header("Content-Type", "text/calendar; charset=utf-8")
  @Header("Cache-Control", "private, max-age=300")
  feed(@Param("file") file: string) {
    const match = /^([A-Za-z0-9_-]{20,200})\.ics$/.exec(file);
    if (!match) throw new NotFoundException("Calendar not found.");
    return this.scheduling.feed(match[1]);
  }
}
