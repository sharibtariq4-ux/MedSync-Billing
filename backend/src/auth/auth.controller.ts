import { Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { AccessTokenGuard } from "./access-token.guard";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  SESSION_HINT_COOKIE,
  readCookie,
  serializeCookie,
} from "./auth-cookies";
import { AuthService, ClientContext, IssuedSession, StaleRefreshException } from "./auth.service";
import { CurrentUser } from "./current-user.decorator";
import { AcceptInvitationDto } from "./dto/accept-invitation.dto";
import { LoginDto } from "./dto/login.dto";
import { TwoFactorLoginDto } from "./dto/two-factor.dto";
import { RegisterOrganizationDto } from "./dto/register-organization.dto";
import { RegisterPatientDto } from "./dto/register-patient.dto";
import { RegisterStaffDto } from "./dto/register-staff.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { EmailOnlyDto, VerifyEmailDto } from "./dto/email-verification.dto";
import { AuthenticatedUser } from "./auth.types";

/** Credential endpoints: 10 attempts per minute per client IP. */
const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post("register-organization")
  @Throttle(CREDENTIAL_LIMIT)
  async registerOrganization(
    @Body() dto: RegisterOrganizationDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respondWithSession(
      response,
      await this.auth.registerOrganization(dto, this.client(request)),
    );
  }

  @Get("registration-options")
  registrationOptions() {
    return this.auth.registrationOptions();
  }

  /** Creates the account and emails a verification code; no session until the code is verified. */
  @Post("register-patient")
  @Throttle(CREDENTIAL_LIMIT)
  registerPatient(@Body() dto: RegisterPatientDto, @Req() request: Request) {
    return this.auth.registerPatient(dto, this.client(request));
  }

  /** Staff sign-up: verified email, then administrator approval. */
  @Post("register-staff")
  @Throttle(CREDENTIAL_LIMIT)
  registerStaff(@Body() dto: RegisterStaffDto, @Req() request: Request) {
    return this.auth.registerStaff(dto, this.client(request));
  }

  @Post("verify-email")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.verifyEmail(dto, this.client(request));
    return "pendingApproval" in result ? result : this.respondWithSession(response, result);
  }

  @Post("resend-verification")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  resendVerification(@Body() dto: EmailOnlyDto) {
    return this.auth.resendVerification(dto.email);
  }

  @Post("forgot-password")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  forgotPassword(@Body() dto: EmailOnlyDto, @Req() request: Request) {
    return this.auth.forgotPassword(dto.email, this.client(request));
  }

  @Post("reset-password")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  resetPassword(@Body() dto: ResetPasswordDto, @Req() request: Request) {
    return this.auth.resetPassword(dto, this.client(request));
  }

  @Get("invitations/:token")
  @Throttle(CREDENTIAL_LIMIT)
  previewInvitation(@Param("token") token: string) {
    return this.auth.previewInvitation(token);
  }

  @Post("accept-invitation")
  @Throttle(CREDENTIAL_LIMIT)
  async acceptInvitation(
    @Body() dto: AcceptInvitationDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respondWithSession(
      response,
      await this.auth.acceptInvitation(dto, this.client(request)),
    );
  }

  @Post("login")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(dto, this.client(request));
    // With two-step sign-in on, no cookies yet: the browser sends the code with the challenge.
    if ("twoFactorRequired" in result) return result;
    return this.respondWithSession(response, result);
  }

  @Post("login/two-factor")
  @HttpCode(200)
  @Throttle(CREDENTIAL_LIMIT)
  async loginTwoFactor(
    @Body() dto: TwoFactorLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respondWithSession(response, await this.auth.completeTwoFactor(dto.challenge, dto.code, this.client(request)));
  }

  @Post("refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    try {
      return this.respondWithSession(
        response,
        await this.auth.refresh(readCookie(request.headers.cookie, REFRESH_COOKIE), this.client(request)),
      );
    } catch (error) {
      // A dead session clears its cookies so the proxy stops treating it as signed in.
      if (!(error instanceof StaleRefreshException)) this.setCookies(response, "", "", 0, 0);
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(readCookie(request.headers.cookie, REFRESH_COOKIE), this.client(request));
    this.setCookies(response, "", "", 0, 0);
    return { success: true };
  }

  @Get("me")
  @UseGuards(AccessTokenGuard)
  currentUser(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.currentUser(user);
  }

  private respondWithSession(response: Response, session: IssuedSession) {
    const refreshSeconds = Math.max(
      0,
      Math.floor((session.refreshExpiresAt.getTime() - Date.now()) / 1000),
    );
    // The access cookie outlives the JWT slightly; the JWT expiry is authoritative.
    this.setCookies(response, session.accessToken, session.refreshToken, 15 * 60, refreshSeconds);
    return { user: session.user };
  }

  private setCookies(
    response: Response,
    accessToken: string,
    refreshToken: string,
    accessSeconds: number,
    refreshSeconds: number,
  ) {
    const secure = this.config.get<string>("NODE_ENV") === "production";
    response.setHeader("Set-Cookie", [
      serializeCookie(ACCESS_COOKIE, accessToken, { maxAgeSeconds: accessSeconds, path: "/", secure }),
      serializeCookie(REFRESH_COOKIE, refreshToken, {
        maxAgeSeconds: refreshSeconds,
        path: REFRESH_COOKIE_PATH,
        secure,
      }),
      serializeCookie(SESSION_HINT_COOKIE, refreshSeconds > 0 ? "1" : "", {
        maxAgeSeconds: refreshSeconds,
        path: "/",
        secure,
      }),
    ]);
  }

  private client(request: Request): ClientContext {
    return { ipAddress: request.ip, userAgent: request.headers["user-agent"] };
  }
}
