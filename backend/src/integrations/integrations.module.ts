import { Body, Controller, ForbiddenException, Global, Headers, HttpCode, Module, Post, Req, Res, UnauthorizedException, UseGuards, type RawBodyRequest } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IsNumber, IsOptional, Max, Min } from "class-validator";
import { Request, Response } from "express";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthModule } from "../auth/auth.module";
import { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { Permission } from "../auth/permissions";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { OnlinePaymentService } from "../payments-online/online-payment.service";
import { StripeService } from "../payments-online/stripe.service";
import { PrismaService } from "../prisma/prisma.service";
import { OPT_IN_WORDS, OPT_OUT_WORDS, SmsService } from "../sms/sms.service";

class CheckoutDto {
  /** Part of the balance; the whole balance when left out. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100_000) amount?: number;
}

/** A patient starts paying their balance by card. */
@Controller("portal/payments")
@UseGuards(AccessTokenGuard, PermissionsGuard)
@RequirePermissions(Permission.SelfPortal)
export class PortalPaymentController {
  constructor(private readonly payments: OnlinePaymentService) {}

  @Post("checkout")
  @HttpCode(200)
  checkout(@Body() dto: CheckoutDto, @CurrentUser() user: AuthenticatedUser) {
    return this.payments.startCheckout(user, dto.amount);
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
  ) {}

  @Post("stripe")
  @HttpCode(200)
  async stripeEvent(@Req() request: RawBodyRequest<Request>, @Headers("stripe-signature") signature: string | undefined) {
    if (!request.rawBody || !this.stripe.verifyWebhook(request.rawBody, signature)) throw new UnauthorizedException("Invalid signature.");
    const event = JSON.parse(request.rawBody.toString("utf8")) as Parameters<OnlinePaymentService["handleEvent"]>[0];
    return this.payments.handleEvent(event);
  }

  /** Replies to our texts. STOP (and similar) opts the number out; START opts it back in. */
  @Post("twilio/sms")
  @HttpCode(200)
  async smsReply(@Body() body: Record<string, string>, @Headers("x-twilio-signature") signature: string | undefined, @Res() response: Response) {
    const url = this.config.get<string>("TWILIO_WEBHOOK_URL");
    if (!url) throw new ForbiddenException("Text replies aren't set up (TWILIO_WEBHOOK_URL).");
    if (!this.sms.verifySignature(url, body, signature)) throw new UnauthorizedException("Invalid signature.");
    const from = SmsService.toE164(body.From);
    const word = (body.Body ?? "").trim().toUpperCase().replace(/[^A-Z]/g, "");
    const optOut = OPT_OUT_WORDS.includes(word);
    const optIn = OPT_IN_WORDS.includes(word);
    if (from && (optOut || optIn)) {
      // Phones are stored as typed, so compare normalized numbers.
      const candidates = await this.prisma.patient.findMany({
        where: optOut ? { smsOptIn: true, phone: { not: null } } : { smsOptIn: false, smsOptedOutAt: { not: null }, phone: { not: null } },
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
  controllers: [PortalPaymentController, WebhookController],
  providers: [SmsService, StripeService, OnlinePaymentService],
  exports: [SmsService, StripeService, OnlinePaymentService],
})
export class IntegrationsModule {}
