// API › Access › purchases · module wiring · used by: public pricing page and Admin panel
// What it does: Connects the purchases module's parts and holds its HTTP routes under /api/v1/purchases.
import { Body, Controller, ForbiddenException, HttpCode, Inject, Injectable, Module, Post, Req } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { AccountType } from "@prisma/client";
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import type { Request } from "express";
import { AccountsModule } from "../accounts/accounts.module";
import { PROVISIONED_TYPES, ProvisioningService } from "../accounts/provisioning.service";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { PAYMENT_PROVIDER, TestPaymentProvider, type PaymentProvider } from "./payment-provider";

export class CheckoutDto {
  @IsIn(PROVISIONED_TYPES, { message: "Choose a plan." }) plan!: AccountType;
  @IsIn(["MONTHLY", "YEARLY"]) cycle!: "MONTHLY" | "YEARLY";
  @IsString() @MinLength(2) @MaxLength(120) hospitalName!: string;
  @IsEmail({}, { message: "Enter a valid hospital email." }) @MaxLength(254) hospitalEmail!: string;
  @Matches(/^\+?[0-9][0-9 -]{6,19}$/, { message: "Enter a phone number, such as 0300 1234567 or +92 300 1234567." }) phone!: string;
  @IsIn(["PK", "OTHER"]) country!: "PK" | "OTHER";
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @IsString() @MaxLength(80) yourName?: string;
}

@Injectable()
export class PurchaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly provisioning: ProvisioningService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
  ) {}

  /** Test checkout: TEST_CHECKOUT=on in the API's settings. No money is taken; the purchase is marked TEST. */
  isOpen() {
    return this.config.get<string>("TEST_CHECKOUT")?.trim().toLowerCase() === "on";
  }

  async checkout(dto: CheckoutDto, ipAddress?: string) {
    if (!this.isOpen()) throw new ForbiddenException("Buying online isn't open yet. Contact MedSync to get an account.");
    const plan = await this.prisma.packagePlan.findUniqueOrThrow({ where: { type: dto.plan } });
    const amount = Number(dto.cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice);
    const charge = await this.payments.charge({ amount, currency: plan.currency, description: `${plan.name} (${dto.cycle.toLowerCase()})`, buyerEmail: dto.hospitalEmail });
    const [first, ...rest] = (dto.yourName ?? "").trim().split(/\s+/);
    const made = await this.provisioning.provision({
      type: dto.plan,
      hospitalName: dto.hospitalName,
      hospitalEmail: dto.hospitalEmail,
      phone: dto.phone,
      country: dto.country,
      timezone: dto.timezone,
      cycle: dto.cycle,
      price: amount,
      adminFirstName: first || undefined,
      adminLastName: rest.join(" ") || undefined,
      ipAddress,
      alsoInside: async (tx, { organizationId, adminUserId }) => {
        const purchase = await tx.purchase.create({
          data: {
            planType: dto.plan,
            cycle: dto.cycle,
            amount,
            currency: plan.currency,
            status: charge.status,
            provider: this.payments.name,
            providerRef: charge.reference,
            hospitalName: dto.hospitalName.trim(),
            buyerEmail: dto.hospitalEmail.trim().toLowerCase(),
            buyerPhone: dto.phone.trim(),
            organizationId,
            adminUserId,
            ipAddress,
          },
        });
        await tx.auditEvent.create({
          data: { organizationId, action: "PURCHASE_COMPLETED", entityType: "Purchase", entityId: purchase.id, ipAddress, details: { plan: dto.plan, status: charge.status, amount } },
        });
      },
    });
    await this.provisioning.tellSuperAdmins(
      `New ${charge.status === "TEST" ? "test " : ""}purchase: ${plan.name}`,
      `${made.hospitalName} bought ${plan.name}. Their administrator is ${made.adminId} (${made.hospitalEmail}).`,
    );
    return {
      status: charge.status,
      plan: plan.name,
      hospitalName: made.hospitalName,
      hospitalCode: made.hospitalCode,
      hospitalEmail: made.hospitalEmail,
      adminId: made.adminId,
      adminRole: made.adminRole,
      email: made.adminEmail,
      temporaryPassword: made.temporaryPassword,
      expiresAt: made.expiresAt,
      loginUrl: made.loginUrl,
    };
  }
}

/** Public: the pricing page's checkout. Rate-limited per network address. */
@Controller("purchases")
export class PurchaseController {
  constructor(private readonly purchases: PurchaseService) {}

  @Post("checkout")
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 10 * 60_000 } })
  checkout(@Body() dto: CheckoutDto, @Req() request: Request) {
    return this.purchases.checkout(dto, request.ip);
  }

  /** Whether the test checkout is open, for the pricing page. */
  @Post("status")
  @HttpCode(200)
  status() {
    return { open: this.purchases.isOpen(), mode: "test" };
  }
}

@Module({
  imports: [AccountsModule],
  controllers: [PurchaseController],
  providers: [PurchaseService, { provide: PAYMENT_PROVIDER, useClass: TestPaymentProvider }],
})
export class PurchaseModule {}
