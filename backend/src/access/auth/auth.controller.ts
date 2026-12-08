// API › Access › auth · HTTP routes (controller) · used by: all portals (sign-in)
// What it does: HTTP routes under /api/v1/auth. Each route checks sign-in and permissions, then calls the service.
import { Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { AccessTokenGuard } from "./access-token.guard";
import { AllowWithoutTwoFactor } from "./allow-without-two-factor.decorator";
import { AllowBeforePasswordChange } from "./allow-before-password-change.decorator";
import { FirstPasswordDto } from "./dto/first-password.dto";
import { REFRESH_COOKIE, clearSession, readCookie, sendSession } from "./auth-cookies";
import { AuthService, ClientContext, IssuedSession, StaleRefreshException } from "./auth.service";
import { CurrentUser } from "./current-user.decorator";
import { AcceptInvitationDto } from "./dto/accept-invitation.dto";
import { LoginDto } from "./dto/login.dto";
import { TwoFactorLoginDto } from "./dto/two-factor.dto";
import { RegisterOrganizationDto } from "./dto/register-organization.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { EmailOnlyDto, IdentifierDto } from "./dto/email-verification.dto";
import { SwitchHospitalDto } from "./dto/switch-hospital.dto";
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

  @Post("resend-verification")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  resendVerification(@Body() dto: EmailOnlyDto) {
    return this.auth.resendVerification(dto.email);
  }

  @Post("forgot-password")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  forgotPassword(@Body() dto: IdentifierDto, @Req() request: Request) {
    return this.auth.forgotPassword(dto.identifier, this.client(request));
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

  /** Opens the same person's profile in another hospital. */
  @Post("switch-hospital")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async switchHospital(
    @Body() dto: SwitchHospitalDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respondWithSession(response, await this.auth.switchHospital(user, dto.organizationId, this.client(request)));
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
      if (!(error instanceof StaleRefreshException)) clearSession(response, this.config.get<string>("NODE_ENV") === "production");
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(readCookie(request.headers.cookie, REFRESH_COOKIE), this.client(request));
    clearSession(response, this.config.get<string>("NODE_ENV") === "production");
    return { success: true };
  }

  @Get("me")
  @UseGuards(AccessTokenGuard)
  @AllowWithoutTwoFactor()
  @AllowBeforePasswordChange()
  currentUser(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.currentUser(user);
  }

  /** After signing in with the hospital's starter key: the person's own password. */
  @Post("first-password")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  @AllowWithoutTwoFactor()
  @AllowBeforePasswordChange()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  chooseFirstPassword(@Body() dto: FirstPasswordDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.auth.chooseFirstPassword(user, dto, this.client(request));
  }

  private respondWithSession(response: Response, session: IssuedSession) {
    return sendSession(response, session, this.config.get<string>("NODE_ENV") === "production");
  }

  private client(request: Request): ClientContext {
    return { ipAddress: request.ip, userAgent: request.headers["user-agent"] };
  }
}
