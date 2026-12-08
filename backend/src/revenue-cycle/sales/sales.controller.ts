// API › Revenue cycle › sales · HTTP routes (controller) · used by: Receptionist, Biller and Patient
// What it does: Point of sale, products and stock, packages, memberships, gift cards, account credit.
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AccessTokenGuard } from "../../access/auth/access-token.guard";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { CurrentUser } from "../../access/auth/current-user.decorator";
import { Permission } from "../../access/auth/permissions";
import { RequirePermissions } from "../../access/auth/permissions.decorator";
import { PermissionsGuard } from "../../access/auth/permissions.guard";
import { SalesService } from "./sales.service";

const MONEY = { maxDecimalPlaces: 2 };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: "Use a YYYY-MM-DD date." };
const VISIT_TYPES = ["NEW_PATIENT", "FOLLOW_UP", "ANNUAL_WELLNESS", "SICK_VISIT", "PROCEDURE", "TELEHEALTH"];

class ProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(60) sku?: string | null;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsIn(["PRODUCT", "SERVICE"]) kind?: "PRODUCT" | "SERVICE";
  @IsOptional() @IsNumber(MONEY) @Min(0) @Max(99_999_999) price?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(30) taxRate?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) reorderLevel?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) openingStock?: number;
}

class StockDto {
  @IsInt() @Min(-100_000) @Max(100_000) change!: number;
  @IsIn(["RESTOCK", "ADJUSTMENT"]) reason!: "RESTOCK" | "ADJUSTMENT";
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

class OfferDto {
  @IsOptional() @IsIn(["PACKAGE", "MEMBERSHIP"]) kind?: "PACKAGE" | "MEMBERSHIP";
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsOptional() @IsNumber(MONEY) @Min(0) @Max(99_999_999) price?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(30) taxRate?: number;
  @IsOptional() @IsInt() @Min(1) @Max(500) visits?: number | null;
  @IsOptional() @IsIn([...VISIT_TYPES, null]) visitType?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(3650) validDays?: number | null;
  @IsOptional() @IsIn(["MONTHLY", "YEARLY"]) billingInterval?: "MONTHLY" | "YEARLY" | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountPercent?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class PaymentMethodsDto {
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) methods!: string[];
}

class SaleLineDto {
  @IsIn(["PRODUCT", "PACKAGE", "MEMBERSHIP", "GIFT_CARD", "CUSTOM"]) kind!: "PRODUCT" | "PACKAGE" | "MEMBERSHIP" | "GIFT_CARD" | "CUSTOM";
  @IsOptional() @IsString() @MaxLength(40) refId?: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsInt() @Min(1) @Max(1000) quantity!: number;
  @IsOptional() @IsNumber(MONEY) @Min(0) @Max(99_999_999) unitPrice?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountPercent?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(30) taxRate?: number;
  @IsOptional() @IsString() @MaxLength(120) recipientName?: string;
  @IsOptional() @IsEmail() @MaxLength(200) recipientEmail?: string;
  @IsOptional() @IsString() @MaxLength(300) message?: string;
}

class TenderDto {
  @IsString() @MaxLength(40) method!: string;
  @IsNumber(MONEY) @Min(0) @Max(99_999_999) amount!: number;
  @IsOptional() @IsString() @MaxLength(60) reference?: string;
  @IsOptional() @IsString() @MaxLength(20) giftCardCode?: string;
  @IsOptional() @IsString() @MaxLength(40) creditMemoId?: string;
}

class SaleDto {
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsOptional() @IsString() @MaxLength(120) customerName?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SaleLineDto) lines!: SaleLineDto[];
  @IsOptional() @IsString() @MaxLength(200) discountReason?: string;
  @IsOptional() @IsNumber(MONEY) @Min(0) @Max(3_000_000) tipAmount?: number;
  @IsOptional() @IsString() @MaxLength(40) tipUserId?: string;
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => TenderDto) tenders!: TenderDto[];
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

class TendersDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => TenderDto) tenders!: TenderDto[];
}

class ReasonDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

class SalesQueryDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) from?: string;
  @IsOptional() @Matches(DATE, DATE_MESSAGE) to?: string;
  @IsOptional() @IsIn(["OPEN", "PAID", "VOID"]) status?: string;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
}

class PeriodDto {
  @Matches(DATE, DATE_MESSAGE) from!: string;
  @Matches(DATE, DATE_MESSAGE) to!: string;
}

class CreditDto {
  @IsString() @MaxLength(40) patientId!: string;
  @IsNumber(MONEY) @Min(0.01) @Max(1_500_000) amount!: number;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

class RedeemDto {
  @IsString() @MaxLength(40) patientPackageId!: string;
}

class SearchDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

/** Stage 7f: point of sale, products and stock, packages, memberships, gift cards, account credit. */
@Controller()
@UseGuards(AccessTokenGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  /* ---------- Catalog ---------- */

  @Get("catalog")
  catalog(@CurrentUser() user: AuthenticatedUser) {
    return this.sales.catalog(user);
  }

  @Post("products")
  createProduct(@Body() dto: ProductDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.saveProduct(null, dto, user, request.ip);
  }

  @Patch("products/:id")
  updateProduct(@Param("id") id: string, @Body() dto: ProductDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.saveProduct(id, dto, user, request.ip);
  }

  @Post("products/:id/stock")
  @HttpCode(200)
  adjustStock(@Param("id") id: string, @Body() dto: StockDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.adjustStock(id, dto, user, request.ip);
  }

  @Get("products/:id/stock")
  stockHistory(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.stockHistory(id, user);
  }

  @Post("offers")
  createOffer(@Body() dto: OfferDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.saveOffer(null, dto, user, request.ip);
  }

  @Patch("offers/:id")
  updateOffer(@Param("id") id: string, @Body() dto: OfferDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.saveOffer(id, dto, user, request.ip);
  }

  @Patch("payment-methods")
  setPaymentMethods(@Body() dto: PaymentMethodsDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.setPaymentMethods(dto.methods, user, request.ip);
  }

  /* ---------- Sales ---------- */

  @Get("sales")
  list(@Query() query: SalesQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.listSales(user, query);
  }

  @Get("sales/report")
  report(@Query() query: PeriodDto, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.report(user, query.from, query.to);
  }

  @Get("sales/:id")
  get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.getSale(id, user);
  }

  @Post("sales")
  create(@Body() dto: SaleDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.createSale(dto, user, request.ip);
  }

  @Post("sales/:id/payments")
  @HttpCode(200)
  pay(@Param("id") id: string, @Body() dto: TendersDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.addPayment(id, dto.tenders, user, request.ip);
  }

  @Post("sales/:id/void")
  @HttpCode(200)
  void(@Param("id") id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.voidSale(id, dto.reason, user, request.ip);
  }

  /* ---------- Gift cards ---------- */

  @Get("gift-cards")
  giftCards(@Query() query: SearchDto, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.listGiftCards(user, query.q?.trim() || undefined, query.after);
  }

  @Get("gift-cards/balance/:code")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @RequirePermissions(Permission.SalesWrite)
  balance(@Param("code") code: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.giftCardBalance(code, user);
  }

  @Get("gift-cards/:id")
  giftCard(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.giftCardDetail(id, user);
  }

  @Post("gift-cards/:id/void")
  @HttpCode(200)
  voidGiftCard(@Param("id") id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.voidGiftCard(id, dto.reason, user, request.ip);
  }

  /* ---------- Account credit, packages, memberships ---------- */

  @Get("patients/:id/wallet")
  wallet(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.wallet(id, user);
  }

  @Post("credit-memos")
  issueCredit(@Body() dto: CreditDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.issueCredit(dto, user, request.ip);
  }

  @Post("credit-memos/:id/void")
  @HttpCode(200)
  voidCredit(@Param("id") id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.voidCredit(id, dto.reason, user, request.ip);
  }

  @Post("patient-packages/:id/cancel")
  @HttpCode(200)
  cancelPackage(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.cancelMembership(id, user, request.ip);
  }

  @Get("appointments/:id/packages")
  appointmentPackages(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.appointmentOptions(id, user);
  }

  @Post("appointments/:id/packages")
  @HttpCode(200)
  redeem(@Param("id") id: string, @Body() dto: RedeemDto, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.redeem(id, dto.patientPackageId, user, request.ip);
  }

  @Post("appointments/:id/packages/undo")
  @HttpCode(200)
  undoRedeem(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    return this.sales.undoRedeem(id, user, request.ip);
  }

  /* ---------- Patient portal ---------- */

  @Get("portal/wallet")
  @RequirePermissions(Permission.SelfPortal)
  myWallet(@CurrentUser() user: AuthenticatedUser) {
    return this.sales.myWallet(user);
  }

  @Get("portal/sales/:id")
  @RequirePermissions(Permission.SelfPortal)
  mySale(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.getSale(id, user);
  }

  @Get("portal/gift-cards/:code")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions(Permission.SelfPortal)
  myGiftCardBalance(@Param("code") code: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sales.giftCardBalance(code, user);
  }
}
