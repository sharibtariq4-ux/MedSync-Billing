// API › Platform › integrations · module wiring · used by: Admin
// What it does: Connects the integrations module's parts and holds its HTTP routes under /api/v1/online-payments, /api/v1/integrations/keys, /api/v1/portal/payments, /api/v1/webhooks.
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Global, Headers, HttpCode, Module, Param, Post, Query, Req, Res, UnauthorizedException, UseGuards, type RawBodyRequest } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { Request, Response } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthModule } from "../../access/auth/auth.module";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { OnlinePaymentService, type StripeEvent } from "../../revenue-cycle/payments-online/online-payment.service";
import { SavedCardService } from "../../revenue-cycle/payments-online/saved-card.service";
import { StripeService } from "../../revenue-cycle/payments-online/stripe.service";
import { PrismaService } from "../prisma/prisma.service";
import { OPT_IN_WORDS, OPT_OUT_WORDS, SmsService } from "../sms/sms.service";
import { PracticeCredentials, SERVER_ACCOUNT } from "./practice-credentials.service";
import { NotInDemo } from "../common/demo-mode";

class CheckoutDto {
  /** Part of the balance; the whole balance when left out. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(99_999_999) amount?: number;
  /** Pay this desk sale, dues or fee instead of visit balances. */
  @IsOptional() @IsString() @MaxLength(40) saleId?: string;
}

class RefundOnlineDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99_999_999) amount!: number;
}

class StripeKeysDto {
  @Matches(/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,250}$/, { message: "Enter a Stripe secret or restricted key (it starts with sk_ or rk_)." })
  secretKey!: string;
  @Matches(/^whsec_[A-Za-z0-9+/=_-]{10,250}$/, { message: "Enter the webhook signing secret (it starts with whsec_)." })
  webhookSecret!: string;
}

class TwilioKeysDto {
  @Matches(/^AC[0-9a-f]{32}$/i, { message: "Enter the Account SID (AC followed by 32 characters)." }) accountSid!: string;
  @Matches(/^[0-9a-f]{32}$/i, { message: "Enter the 32-character auth token." }) authToken!: string;
  @IsOptional() @Matches(/^(MG[0-9a-f]{32})?$/i, { message: "A messaging service SID starts with MG." }) messagingServiceSid?: string;
  @IsOptional() @Matches(/^(\+[1-9]\d{7,14})?$/, { message: "Enter the number like +15185550142." }) fromNumber?: string;
}

/** Card payments for staff: what can be refunded, and refunding it. */
@Controller("online-payments")
@UseGuards(AccessTokenGuard)
export class StaffOnlinePaymentController {
  constructor(private readonly payments: OnlinePaymentService) {}

  @Get()
  details(@CurrentUser() user: AuthenticatedUser, @Query("paymentId") paymentId?: string, @Query("saleId") saleId?: string) {
    return this.payments.details(user, { paymentId: paymentId || undefined, saleId: saleId || undefined });
  }

  @Post(":id/refund")
  @HttpCode(200)
  refund(@Param("id") id: string, @Body() dto: RefundOnlineDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.payments.refund(id, dto.amount, user, request.ip);
  }
}

/** The practice's own Stripe and Twilio keys. They can be replaced or removed, but never read back. */
@Controller("integrations/keys")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.IntegrationsManage)
export class IntegrationKeysController {
  constructor(private readonly credentials: PracticeCredentials) {}

  @Post("stripe")
  @HttpCode(200)
  async stripe(@Body() dto: StripeKeysDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    await this.credentials.save("stripe_account", { secretKey: dto.secretKey, webhookSecret: dto.webhookSecret }, user, request.ip);
    return { saved: true };
  }

  @Post("twilio")
  @HttpCode(200)
  async twilio(@Body() dto: TwilioKeysDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    if (!dto.messagingServiceSid && !dto.fromNumber) throw new BadRequestException("Enter a messaging service SID or a from number.");
    await this.credentials.save("twilio_account", {
      accountSid: dto.accountSid,
      authToken: dto.authToken,
      ...(dto.messagingServiceSid ? { messagingServiceSid: dto.messagingServiceSid } : {}),
      ...(dto.fromNumber ? { fromNumber: dto.fromNumber } : {}),
    }, user, request.ip);
    return { saved: true };
  }

  @Delete(":provider")
  async remove(@Param("provider") provider: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    if (provider !== "stripe" && provider !== "twilio") throw new BadRequestException("Unknown service.");
    await this.credentials.remove(provider === "stripe" ? "stripe_account" : "twilio_account", user, request.ip);
    return { removed: true };
  }
}

/** A patient starts paying their balance by card. */
@NotInDemo()
@Controller("portal/payments")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.SelfPortal)
export class PortalPaymentController {
  constructor(private readonly payments: OnlinePaymentService) {}

  @Post("checkout")
  @HttpCode(200)
  checkout(@Body() dto: CheckoutDto, @CurrentUser() user: AuthenticatedUser) {
    return this.payments.startCheckout(user, dto.amount, dto.saleId);
  }
}

/**
 * Calls from outside services. No session: each request is authenticated by the
 * provider's signature, and anything unsigned is refused.
 */
@Controller("webhooks")
export class WebhookController {
  constructor(
    private readonly stripe: StripeService,
    private readonly payments: OnlinePaymentService,
    private readonly sms: SmsService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly credentials: PracticeCredentials,
    private readonly savedCards: SavedCardService,
  ) {}

  /** The server's Stripe account. */
  @Post("stripe")
  @HttpCode(200)
  stripeEvent(@Req() request: RawBodyRequest<Request>, @Headers("stripe-signature") signature: string | undefined) {
    return this.handleStripe(request, signature, this.credentials.serverStripe()?.webhookSecret, SERVER_ACCOUNT);
  }

  /** A practice's own Stripe account: only that practice's secret is accepted, and only for its payments. */
  @Post("stripe/:organizationId")
  @HttpCode(200)
  async practiceStripeEvent(@Param("organizationId") organizationId: string, @Req() request: RawBodyRequest<Request>, @Headers("stripe-signature") signature: string | undefined) {
    const keys = await this.credentials.own(organizationId, "stripe_account");
    return this.handleStripe(request, signature, keys?.webhookSecret, organizationId);
  }

  private handleStripe(request: RawBodyRequest<Request>, signature: string | undefined, secret: string | undefined, account: string) {
    if (!secret || !request.rawBody || !this.stripe.verifyWebhook(secret, request.rawBody, signature)) throw new UnauthorizedException("Invalid signature.");
    const event = JSON.parse(request.rawBody.toString("utf8")) as StripeEvent;
    const object = event.data.object;
    if (event.type === "checkout.session.completed" && object.mode === "setup") return this.savedCards.completeSaving(object, account);
    return this.payments.handleEvent(event, account);
  }

  /** Replies to our texts. STOP (and similar) opts the number out; START opts it back in. */
  @Post("twilio/sms")
  @HttpCode(200)
  async smsReply(@Body() body: Record<string, string>, @Headers("x-twilio-signature") signature: string | undefined, @Res() response: Response) {
    const url = this.config.get<string>("TWILIO_WEBHOOK_URL");
    if (!url) throw new ForbiddenException("Text replies aren't set up (TWILIO_WEBHOOK_URL).");
    const token = this.credentials.serverTwilio()?.authToken;
    if (!token || !this.sms.verifySignature(token, url, body, signature)) throw new UnauthorizedException("Invalid signature.");
    return this.handleReply(body, response, await this.credentials.serverOrganizations("twilio_account"));
  }

  /** Replies to a practice's own number. */
  @Post("twilio/sms/:organizationId")
  @HttpCode(200)
  async practiceSmsReply(@Param("organizationId") organizationId: string, @Body() body: Record<string, string>, @Headers("x-twilio-signature") signature: string | undefined, @Res() response: Response) {
    const keys = await this.credentials.own(organizationId, "twilio_account");
    // Twilio signs the public address it called.
    const origin = (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").replace(/\/$/, "");
    if (!keys || !this.sms.verifySignature(keys.authToken, `${origin}/api/v1/webhooks/twilio/sms/${organizationId}`, body, signature)) throw new UnauthorizedException("Invalid signature.");
    return this.handleReply(body, response, [organizationId]);
  }

  private async handleReply(body: Record<string, string>, response: Response, organizationIds: string[]) {
    const from = SmsService.toE164(body.From);
    const word = (body.Body ?? "").trim().toUpperCase().replace(/[^A-Z]/g, "");
    const optOut = OPT_OUT_WORDS.includes(word);
    const optIn = OPT_IN_WORDS.includes(word);
    if (from && (optOut || optIn)) {
      // Phones are stored as typed, so compare normalized numbers.
      const candidates = await this.prisma.patient.findMany({
        where: {
          organizationId: { in: organizationIds },
          phone: { not: null },
          ...(optOut ? { smsOptIn: true } : { smsOptIn: false, smsOptedOutAt: { not: null } }),
        },
        select: { id: true, organizationId: true, phone: true },
      });
      for (const patient of candidates.filter((candidate) => SmsService.toE164(candidate.phone) === from)) {
        await this.prisma.patient.update({
          where: { id: patient.id },
          data: optOut ? { smsOptIn: false, smsOptedOutAt: new Date() } : { smsOptIn: true, smsOptedOutAt: null, smsConsentAt: new Date() },
        });
        await this.prisma.auditEvent.create({
          data: { organizationId: patient.organizationId, action: optOut ? "SMS_OPTED_OUT" : "SMS_OPTED_IN", entityType: "Patient", entityId: patient.id, details: { via: "text reply" } },
        });
      }
    }
    // Twilio sends the carrier-required STOP/START confirmations itself; reply with nothing.
    response.type("text/xml").send("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>");
  }
}

@Global()
@Module({
  imports: [AuthModule],
  controllers: [PortalPaymentController, StaffOnlinePaymentController, IntegrationKeysController, WebhookController],
  providers: [PracticeCredentials, SmsService, StripeService, OnlinePaymentService, SavedCardService],
  exports: [PracticeCredentials, SmsService, StripeService, OnlinePaymentService, SavedCardService],
})
export class IntegrationsModule {}
