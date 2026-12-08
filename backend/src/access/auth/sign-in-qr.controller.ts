// API › Access › auth · HTTP routes (controller) · used by: all portals (sign-in)
// What it does: Making, listing and revoking sign-in QR codes: for yourself, or (administrators) your hospital's people.
import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength } from "class-validator";
import { Type } from "class-transformer";
import type { Request, Response } from "express";
import { AccessTokenGuard } from "./access-token.guard";
import { sendSession } from "./auth-cookies";
import { AuthenticatedUser } from "./auth.types";
import { CurrentUser } from "./current-user.decorator";
import { QR_LIFETIMES, SignInQrService } from "./sign-in-qr.service";
import { NotInDemo } from "../../platform/common/demo-mode";

export class QrPersonQueryDto {
  @IsOptional() @IsString() @MaxLength(40) userId?: string;
}

export class CreateSignInQrDto {
  @IsOptional() @IsString() @MaxLength(40) userId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @IsIn([...QR_LIFETIMES], { message: "Choose 15 minutes, 1 hour or 24 hours." }) minutes?: number;
}

export class RevokeSignInQrDto {
  @IsOptional() @IsString() @MaxLength(40) userId?: string;
  @IsOptional() @IsString() @MaxLength(40) qrId?: string;
}

export class QrTokenDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,100}$/, { message: "That isn't a MedSync QR code." }) token!: string;
}

/** Making, listing and revoking sign-in QR codes: for yourself, or (administrators) your hospital's people. */
@NotInDemo()
@Controller("sign-in-qr")
@UseGuards(AccessTokenGuard)
export class SignInQrController {
  constructor(private readonly qr: SignInQrService) {}

  @Get()
  list(@Query() query: QrPersonQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.qr.list(user, query.userId);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(@Body() dto: CreateSignInQrDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.qr.create(user, dto, request.ip);
  }

  @Post("revoke")
  @HttpCode(200)
  revoke(@Body() dto: RevokeSignInQrDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.qr.revoke(user, dto, request.ip);
  }
}

/** The phone's side: see what a scanned code opens, then sign in with it. No session needed. */
@Controller("auth/qr")
export class QrSignInController {
  constructor(
    private readonly qr: SignInQrService,
    private readonly config: ConfigService,
  ) {}

  @Post("preview")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  preview(@Body() dto: QrTokenDto) {
    return this.qr.preview(dto.token);
  }

  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() dto: QrTokenDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.qr.signIn(dto.token, { ipAddress: request.ip, userAgent: request.headers["user-agent"] });
    // With two-step sign-in on, no cookies yet: the phone sends the authenticator code next.
    if ("twoFactorRequired" in result) return result;
    return sendSession(response, result, this.config.get<string>("NODE_ENV") === "production");
  }
}
