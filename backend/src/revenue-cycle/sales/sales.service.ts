// API › Revenue cycle › sales · business logic (service) · used by: Receptionist, Biller and Patient
// What it does: Point of sale: products and stock, packages and memberships, gift cards, account credits and desk sales.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { zonedDayRange } from "../../platform/common/zoned-time";
import { NotificationService } from "../../platform/notifications/notification.service";
import { OnlinePaymentService } from "../payments-online/online-payment.service";
import { pageAfter } from "../../platform/common/paging";
import { currencyOf, limitIn, moneyFor, moneyText } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { BASE_PAYMENT_METHODS, customMethods, newGiftCardCode, normalizeGiftCardCode, redeemGiftCard, restoreGiftCard } from "./gift-cards";

type Tx = Prisma.TransactionClient;
const D = (value: Prisma.Decimal.Value | null | undefined) => new Prisma.Decimal(value ?? 0);
const ZERO = D(0);
const cents = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const out = (value: Prisma.Decimal.Value | null | undefined) => D(value).toFixed(2);
const DAY = 86_400_000;

export type SaleLineInput = {
  kind: "PRODUCT" | "PACKAGE" | "MEMBERSHIP" | "GIFT_CARD" | "CUSTOM";
  refId?: string;
  description?: string;
  quantity: number;
  /** Only for GIFT_CARD (the card value) and CUSTOM lines; catalog items use their set price. */
  unitPrice?: number;
  discountPercent?: number;
  /** CUSTOM lines only. */
  taxRate?: number;
  /** GIFT_CARD lines. */
  recipientName?: string;
  recipientEmail?: string;
  message?: string;
};
export type TenderInput = { method: string; amount: number; reference?: string; giftCardCode?: string; creditMemoId?: string };
export type SaleInput = {
  patientId?: string;
  customerName?: string;
  lines: SaleLineInput[];
  discountReason?: string;
  tipAmount?: number;
  tipUserId?: string;
  tenders: TenderInput[];
  notes?: string;
};

export function addInterval(date: Date, interval: string | null | undefined) {
  const next = new Date(date);
  const day = next.getUTCDate();
  if (interval === "YEARLY") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  // 31 Jan + 1 month → 28/29 Feb, not 2/3 March.
  if (next.getUTCDate() !== day) next.setUTCDate(0);
  return next;
}

/**
 * Point of sale: products and stock, packages and memberships, gift cards,
 * account credits and desk sales. This is separate from insurance billing:
 * claim balances stay on claims; a sale is what was rung up at the desk.
 * MedSync records payments taken on the practice's own terminal or in cash;
 * it does not charge cards itself.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly onlinePayments: OnlinePaymentService,
  ) {}

  /* ---------- Access ---------- */

  private can(user: AuthenticatedUser, permission: Permission) {
    return user.permissions.includes(permission);
  }
  private requireSales(user: AuthenticatedUser) {
    if (!this.can(user, Permission.SalesWrite)) throw new ForbiddenException("You do not have access to the point of sale.");
  }
  private requireCatalog(user: AuthenticatedUser) {
    if (!this.can(user, Permission.CatalogManage)) throw new ForbiddenException("Only administrators and billing staff can change prices, stock and offers.");
  }
  private requireStaffRead(user: AuthenticatedUser) {
    if (![Permission.SalesWrite, Permission.CatalogManage, Permission.AppointmentsWrite, Permission.InvoicesRead].some((permission) => this.can(user, permission))) {
      throw new ForbiddenException("You do not have access to patient packages and credits.");
    }
  }

  /** Sales and receipts: the till, billing and finance, not clinicians. */
  private requireSalesRead(user: AuthenticatedUser) {
    if (![Permission.SalesWrite, Permission.CatalogManage, Permission.InvoicesRead, Permission.ReportsFinancial].some((permission) => this.can(user, permission))) {
      throw new ForbiddenException("You do not have access to desk sales.");
    }
  }

  private async serializable<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new ConflictException("Someone else changed this at the same moment. Try again.");
        throw error;
      }
    }
  }

  /** Start of the first day and end of the last day, in the practice's time zone. */
  private async period(organizationId: string, from?: string, to?: string) {
    const DATE = /^\d{4}-\d{2}-\d{2}$/;
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) throw new BadRequestException("Use YYYY-MM-DD dates.");
    const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    const start = from ? zonedDayRange(from, timezone).start : undefined;
    const end = to ? zonedDayRange(to, timezone).end : undefined;
    if (start && end && start > end) throw new BadRequestException("Choose a valid period.");
    return { start, end };
  }

  private async patientOf(organizationId: string, patientId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId }, select: { id: true, firstName: true, lastName: true, userId: true, email: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    return patient;
  }

  /* ---------- Catalog ---------- */

  async catalog(user: AuthenticatedUser) {
    if (!this.can(user, Permission.SalesWrite) && !this.can(user, Permission.CatalogManage)) throw new ForbiddenException("You do not have access to the point of sale.");
    const [products, offers, organization] = await Promise.all([
      this.prisma.product.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
      this.prisma.packageOffer.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ active: "desc" }, { kind: "asc" }, { name: "asc" }] }),
      this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { customPaymentMethods: true } }),
    ]);
    return {
      products: products.map((product) => ({
        ...product,
        price: out(product.price),
        taxRate: Number(product.taxRate),
        lowStock: product.kind === "PRODUCT" && product.reorderLevel !== null && product.stock <= product.reorderLevel,
      })),
      offers: offers.map((offer) => ({ ...offer, price: out(offer.price), taxRate: Number(offer.taxRate), discountPercent: offer.discountPercent === null ? null : Number(offer.discountPercent) })),
      paymentMethods: { base: [...BASE_PAYMENT_METHODS], custom: customMethods(organization.customPaymentMethods) },
      canManage: this.can(user, Permission.CatalogManage),
    };
  }

  async saveProduct(
    id: string | null,
    input: { name?: string; sku?: string | null; description?: string | null; kind?: "PRODUCT" | "SERVICE"; price?: number; taxRate?: number; reorderLevel?: number | null; active?: boolean; openingStock?: number },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    this.requireCatalog(user);
    const data = {
      ...(input.name !== undefined && { name: input.name.trim() }),
      ...(input.sku !== undefined && { sku: input.sku?.trim() || null }),
      ...(input.description !== undefined && { description: input.description?.trim() || null }),
      ...(input.kind !== undefined && { kind: input.kind }),
      ...(input.price !== undefined && { price: D(input.price) }),
      ...(input.taxRate !== undefined && { taxRate: D(input.taxRate) }),
      ...(input.reorderLevel !== undefined && { reorderLevel: input.reorderLevel }),
      ...(input.active !== undefined && { active: input.active }),
    };
    return this.prisma.$transaction(async (tx) => {
      let product;
      if (id) {
        const existing = await tx.product.findFirst({ where: { id, organizationId: user.organizationId } });
        if (!existing) throw new NotFoundException("Product not found.");
        product = await tx.product.update({ where: { id }, data });
      } else {
        if (!input.name?.trim() || input.price === undefined) throw new BadRequestException("A product needs a name and a price.");
        product = await tx.product.create({
          data: { organizationId: user.organizationId, name: input.name.trim(), price: D(input.price), ...data, stock: input.kind === "SERVICE" ? 0 : (input.openingStock ?? 0) },
        });
        if (product.kind === "PRODUCT" && (input.openingStock ?? 0) !== 0) {
          await tx.stockMovement.create({ data: { organizationId: user.organizationId, productId: product.id, change: input.openingStock ?? 0, reason: "RESTOCK", note: "Opening stock", createdById: user.id } });
        }
      }
      await recordAudit(tx, user, id ? "PRODUCT_UPDATED" : "PRODUCT_CREATED", "Product", product.id, { details: { name: product.name }, ipAddress });
      return { ...product, price: out(product.price), taxRate: Number(product.taxRate) };
    });
  }

  async adjustStock(productId: string, input: { change: number; reason: "RESTOCK" | "ADJUSTMENT"; note?: string }, user: AuthenticatedUser, ipAddress?: string) {
    this.requireCatalog(user);
    if (!Number.isInteger(input.change) || input.change === 0) throw new BadRequestException("Enter how many units to add or remove.");
    if (input.reason === "RESTOCK" && input.change < 0) throw new BadRequestException("A restock adds units. Use an adjustment to remove them.");
    if (input.reason === "ADJUSTMENT" && !input.note?.trim()) throw new BadRequestException("Say why the count changed (damaged, expired, recount…).");
    const product = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({ where: { id: productId, organizationId: user.organizationId } });
      if (!existing) throw new NotFoundException("Product not found.");
      if (existing.kind !== "PRODUCT") throw new BadRequestException("Services don't have stock.");
      if (existing.stock + input.change < 0) throw new BadRequestException(`Only ${existing.stock} in stock.`);
      const updated = await tx.product.update({ where: { id: productId }, data: { stock: { increment: input.change } } });
      await tx.stockMovement.create({ data: { organizationId: user.organizationId, productId, change: input.change, reason: input.reason, note: input.note?.trim() || null, createdById: user.id } });
      await recordAudit(tx, user, "STOCK_ADJUSTED", "Product", productId, { details: { change: input.change, reason: input.reason }, ipAddress });
      return updated;
    });
    await this.lowStockAlert(user.organizationId, [product.id]);
    return { ...product, price: out(product.price), taxRate: Number(product.taxRate) };
  }

  async stockHistory(productId: string, user: AuthenticatedUser) {
    this.requireCatalog(user);
    const product = await this.prisma.product.findFirst({ where: { id: productId, organizationId: user.organizationId }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found.");
    return this.prisma.stockMovement.findMany({ where: { organizationId: user.organizationId, productId }, orderBy: { createdAt: "desc" }, take: 100 });
  }

  /** Tells catalog managers once a product drops to its reorder level. */
  private async lowStockAlert(organizationId: string, productIds: string[]) {
    if (!productIds.length) return;
    const low = await this.prisma.product.findMany({
      where: { organizationId, id: { in: productIds }, kind: "PRODUCT", active: true, reorderLevel: { not: null } },
      select: { id: true, name: true, stock: true, reorderLevel: true },
    });
    for (const product of low) {
      if (product.reorderLevel === null || product.stock > product.reorderLevel) continue;
      await this.notifications.notifyRoles(organizationId, [UserRole.ADMIN, UserRole.BILLING_SPECIALIST], {
        type: "LOW_STOCK",
        title: `Low stock: ${product.name} (${product.stock} left)`,
        body: `It's at or below the reorder level of ${product.reorderLevel}.`,
        link: "/dashboard/catalog",
      });
    }
  }

  async saveOffer(
    id: string | null,
    input: {
      kind?: "PACKAGE" | "MEMBERSHIP"; name?: string; description?: string | null; price?: number; taxRate?: number; visits?: number | null;
      visitType?: string | null; validDays?: number | null; billingInterval?: "MONTHLY" | "YEARLY" | null; discountPercent?: number | null; active?: boolean;
    },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    this.requireCatalog(user);
    const existing = id ? await this.prisma.packageOffer.findFirst({ where: { id, organizationId: user.organizationId } }) : null;
    if (id && !existing) throw new NotFoundException("Package or membership not found.");
    const kind = existing?.kind ?? input.kind;
    if (!kind) throw new BadRequestException("Choose package or membership.");
    if (!existing && (!input.name?.trim() || input.price === undefined)) throw new BadRequestException("Give it a name and a price.");
    const visits = input.visits !== undefined ? input.visits : existing?.visits ?? null;
    if (kind === "PACKAGE" && (!visits || visits < 1)) throw new BadRequestException("A package needs the number of visits it includes.");
    const data = {
      ...(input.name !== undefined && { name: input.name.trim() }),
      ...(input.description !== undefined && { description: input.description?.trim() || null }),
      ...(input.price !== undefined && { price: D(input.price) }),
      ...(input.taxRate !== undefined && { taxRate: D(input.taxRate) }),
      ...(input.visits !== undefined && { visits: input.visits }),
      ...(input.visitType !== undefined && { visitType: input.visitType || null }),
      ...(input.validDays !== undefined && { validDays: kind === "PACKAGE" ? input.validDays : null }),
      ...(input.billingInterval !== undefined && { billingInterval: kind === "MEMBERSHIP" ? input.billingInterval ?? "MONTHLY" : null }),
      ...(input.discountPercent !== undefined && { discountPercent: kind === "MEMBERSHIP" && input.discountPercent !== null ? D(input.discountPercent) : null }),
      ...(input.active !== undefined && { active: input.active }),
    };
    const offer = await this.prisma.$transaction(async (tx) => {
      const saved = existing
        ? await tx.packageOffer.update({ where: { id: existing.id }, data })
        : await tx.packageOffer.create({
            data: { organizationId: user.organizationId, kind, name: input.name!.trim(), price: D(input.price), billingInterval: kind === "MEMBERSHIP" ? input.billingInterval ?? "MONTHLY" : null, ...data },
          });
      await recordAudit(tx, user, existing ? "OFFER_UPDATED" : "OFFER_CREATED", "PackageOffer", saved.id, { details: { kind, name: saved.name }, ipAddress });
      return saved;
    });
    return { ...offer, price: out(offer.price), taxRate: Number(offer.taxRate), discountPercent: offer.discountPercent === null ? null : Number(offer.discountPercent) };
  }

  async setPaymentMethods(methods: string[], user: AuthenticatedUser, ipAddress?: string) {
    this.requireCatalog(user);
    const reserved = new Set<string>([...BASE_PAYMENT_METHODS, "EFT", "VIRTUAL_CARD", "OTHER", "WRITE_OFF"]);
    const clean = [...new Set(methods.map((method) => method.trim()).filter(Boolean))];
    if (clean.some((method) => reserved.has(method.toUpperCase().replace(/[\s-]+/g, "_")))) throw new BadRequestException("Cash, check, card, gift card and account credit are already built in.");
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({ where: { id: user.organizationId }, data: { customPaymentMethods: clean } });
      await recordAudit(tx, user, "PAYMENT_METHODS_UPDATED", "Organization", user.organizationId, { details: { methods: clean }, ipAddress });
    });
    return { base: [...BASE_PAYMENT_METHODS], custom: clean };
  }

  /* ---------- Sales ---------- */

  async createSale(input: SaleInput, user: AuthenticatedUser, ipAddress?: string) {
    const currency = await currencyOf(this.prisma, user.organizationId);
    this.requireSales(user);
    if (!input.lines.length) throw new BadRequestException("Add at least one item.");
    const patient = input.patientId ? await this.patientOf(user.organizationId, input.patientId) : null;
    const customerName = patient ? `${patient.firstName} ${patient.lastName}` : input.customerName?.trim() || "Walk-in customer";
    if (input.tipUserId) {
      const staff = await this.prisma.user.findFirst({ where: { id: input.tipUserId, organizationId: user.organizationId, role: { not: UserRole.PATIENT } }, select: { id: true } });
      if (!staff) throw new BadRequestException("Choose a staff member for the tip.");
    }

    const membership = patient ? await this.activeMembership(user.organizationId, patient.id) : null;
    const productIds = input.lines.filter((line) => line.kind === "PRODUCT").map((line) => line.refId ?? "");
    const offerIds = input.lines.filter((line) => line.kind === "PACKAGE" || line.kind === "MEMBERSHIP").map((line) => line.refId ?? "");
    const [products, offers] = await Promise.all([
      this.prisma.product.findMany({ where: { organizationId: user.organizationId, id: { in: productIds }, active: true } }),
      this.prisma.packageOffer.findMany({ where: { organizationId: user.organizationId, id: { in: offerIds }, active: true } }),
    ]);

    // Price every line on the server; the till only sends what was picked.
    const lines = input.lines.map((line) => {
      let description: string;
      let unitPrice: Prisma.Decimal;
      let taxRate = ZERO;
      let memberDiscount = ZERO;
      if (line.kind === "PRODUCT") {
        const product = products.find((candidate) => candidate.id === line.refId);
        if (!product) throw new BadRequestException("One of the products is no longer available.");
        description = product.name;
        unitPrice = D(product.price);
        taxRate = D(product.taxRate);
        if (membership?.discountPercent) memberDiscount = D(membership.discountPercent);
      } else if (line.kind === "PACKAGE" || line.kind === "MEMBERSHIP") {
        const offer = offers.find((candidate) => candidate.id === line.refId && candidate.kind === line.kind);
        if (!offer) throw new BadRequestException("One of the packages or memberships is no longer offered.");
        if (!patient) throw new BadRequestException(`Choose the patient the ${line.kind === "PACKAGE" ? "package" : "membership"} is for.`);
        if (line.kind === "MEMBERSHIP" && line.quantity !== 1) throw new BadRequestException("Sell one membership at a time.");
        description = offer.kind === "MEMBERSHIP" ? `${offer.name} (first ${offer.billingInterval === "YEARLY" ? "year" : "month"})` : offer.name;
        unitPrice = D(offer.price);
        taxRate = D(offer.taxRate);
      } else if (line.kind === "GIFT_CARD") {
        if (line.quantity !== 1) throw new BadRequestException("Sell one gift card per line.");
        const [least, most] = [limitIn(currency, 5), limitIn(currency, 2000)];
        if (!line.unitPrice || line.unitPrice < least || line.unitPrice > most) {
          throw new BadRequestException(`A gift card can be worth ${moneyText(least, currency)} to ${moneyText(most, currency)}.`);
        }
        description = `Gift card${line.recipientName ? ` for ${line.recipientName.trim()}` : ""}`;
        unitPrice = cents(D(line.unitPrice));
      } else {
        if (!line.description?.trim()) throw new BadRequestException("Describe the custom item.");
        if (line.unitPrice === undefined || line.unitPrice < 0) throw new BadRequestException("Enter a price for the custom item.");
        description = line.description.trim();
        unitPrice = cents(D(line.unitPrice));
        taxRate = D(line.taxRate ?? 0);
      }
      const gross = unitPrice.times(line.quantity);
      // Gift cards are cash equivalents: never discounted or taxed.
      const percent = line.kind === "GIFT_CARD" ? ZERO : Prisma.Decimal.max(D(line.discountPercent ?? 0), memberDiscount);
      const discount = cents(gross.times(percent).dividedBy(100));
      const tax = cents(gross.minus(discount).times(taxRate).dividedBy(100));
      return { input: line, kind: line.kind, refId: line.refId ?? null, description, quantity: line.quantity, unitPrice, gross, discount, taxRate, tax, total: gross.minus(discount).plus(tax) };
    });

    const subtotal = lines.reduce((total, line) => total.plus(line.gross), ZERO);
    const discountTotal = lines.reduce((total, line) => total.plus(line.discount), ZERO);
    const taxTotal = lines.reduce((total, line) => total.plus(line.tax), ZERO);
    const tip = cents(D(input.tipAmount ?? 0));
    if (tip.gt(0) && !input.tipUserId) throw new BadRequestException("Choose who the tip is for.");
    if (discountTotal.gt(0) && lines.some((line) => line.input.discountPercent) && !input.discountReason?.trim()) {
      throw new BadRequestException("Give a reason for the discount.");
    }
    const total = subtotal.minus(discountTotal).plus(taxTotal).plus(tip);

    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { customPaymentMethods: true } });
    const allowedMethods = new Set<string>([...BASE_PAYMENT_METHODS, ...customMethods(organization.customPaymentMethods)]);

    const result = await this.serializable(async (tx) => {
      const sequence = await tx.organization.update({ where: { id: user.organizationId }, data: { saleSequence: { increment: 1 } }, select: { saleSequence: true } });
      const sale = await tx.sale.create({
        data: {
          organizationId: user.organizationId,
          number: `S-${String(sequence.saleSequence).padStart(6, "0")}`,
          patientId: patient?.id ?? null,
          customerName,
          subtotal,
          discountTotal,
          discountReason: discountTotal.gt(0) ? input.discountReason?.trim() || (membership ? `${membership.name} member discount` : null) : null,
          taxTotal,
          tipAmount: tip,
          tipUserId: tip.gt(0) ? input.tipUserId ?? null : null,
          total,
          notes: input.notes?.trim() || null,
          createdById: user.id,
        },
      });
      const touchedProducts: string[] = [];
      for (const line of lines) {
        let refId = line.refId;
        if (line.kind === "PRODUCT") {
          const product = products.find((candidate) => candidate.id === line.refId)!;
          if (product.kind === "PRODUCT") {
            const taken = await tx.product.updateMany({ where: { id: product.id, stock: { gte: line.quantity } }, data: { stock: { decrement: line.quantity } } });
            if (taken.count !== 1) {
              const current = await tx.product.findUnique({ where: { id: product.id }, select: { stock: true } });
              throw new BadRequestException(`Only ${current?.stock ?? 0} of ${product.name} in stock.`);
            }
            await tx.stockMovement.create({ data: { organizationId: user.organizationId, productId: product.id, change: -line.quantity, reason: "SALE", saleId: sale.id, createdById: user.id } });
            touchedProducts.push(product.id);
          }
        } else if (line.kind === "PACKAGE" || line.kind === "MEMBERSHIP") {
          const offer = offers.find((candidate) => candidate.id === line.refId)!;
          if (offer.kind === "MEMBERSHIP") {
            const clash = await tx.patientPackage.findFirst({ where: { organizationId: user.organizationId, patientId: patient!.id, kind: "MEMBERSHIP", status: "ACTIVE" } });
            if (clash) throw new BadRequestException(`${customerName} already has an active membership (${clash.name}). Cancel it first.`);
          }
          const now = new Date();
          for (let count = 0; count < line.quantity; count += 1) {
            await tx.patientPackage.create({
              data: {
                organizationId: user.organizationId,
                patientId: patient!.id,
                offerId: offer.id,
                kind: offer.kind,
                name: offer.name,
                price: D(offer.price),
                visitsTotal: offer.visits,
                visitType: offer.visitType,
                discountPercent: offer.discountPercent,
                billingInterval: offer.billingInterval,
                startsAt: now,
                expiresAt: offer.kind === "PACKAGE" && offer.validDays ? new Date(now.getTime() + offer.validDays * DAY) : null,
                periodStart: offer.kind === "MEMBERSHIP" ? now : null,
                nextDueAt: offer.kind === "MEMBERSHIP" ? addInterval(now, offer.billingInterval) : null,
                saleId: sale.id,
                createdById: user.id,
              },
            });
          }
        } else if (line.kind === "GIFT_CARD") {
          let card = null;
          for (let attempt = 0; attempt < 5 && !card; attempt += 1) {
            const code = newGiftCardCode();
            if (await tx.giftCard.findFirst({ where: { organizationId: user.organizationId, code }, select: { id: true } })) continue;
            card = await tx.giftCard.create({
              data: {
                organizationId: user.organizationId,
                code,
                initialAmount: line.unitPrice,
                balance: line.unitPrice,
                purchaserPatientId: patient?.id ?? null,
                recipientName: line.input.recipientName?.trim() || null,
                recipientEmail: line.input.recipientEmail?.trim() || null,
                message: line.input.message?.trim() || null,
                saleId: sale.id,
                createdById: user.id,
              },
            });
          }
          if (!card) throw new ConflictException("Couldn't create a unique gift card code. Try again.");
          await tx.giftCardTransaction.create({ data: { organizationId: user.organizationId, giftCardId: card.id, amount: line.unitPrice, kind: "ISSUE", saleId: sale.id, createdById: user.id } });
          refId = card.id;
        }
        await tx.saleLine.create({
          data: {
            organizationId: user.organizationId,
            saleId: sale.id,
            kind: line.kind,
            refId,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discount: line.discount,
            taxRate: line.taxRate,
            tax: line.tax,
            total: line.total,
          },
        });
      }
      const change = await this.applyTenders(tx, user, sale.id, patient?.id ?? null, total, ZERO, input.tenders, allowedMethods, lines.some((line) => line.kind === "GIFT_CARD"));
      const saved = await tx.sale.findUniqueOrThrow({ where: { id: sale.id } });
      if (saved.status === "OPEN") {
        if (!patient) throw new BadRequestException("Take full payment, or choose a patient so the balance stays on their account.");
        if (lines.some((line) => line.kind === "GIFT_CARD")) throw new BadRequestException("Gift cards must be paid in full.");
      }
      await recordAudit(tx, user, "SALE_COMPLETED", "Sale", sale.id, { details: { number: sale.number, total: out(total), status: saved.status }, ipAddress });
      return { saleId: sale.id, changeDue: change, touchedProducts };
    });
    await this.lowStockAlert(user.organizationId, result.touchedProducts);
    return { ...(await this.getSale(result.saleId, user)), changeDue: out(result.changeDue) };
  }

  /**
   * Records tenders against a sale. Cash may exceed what's owed (change is given);
   * any other method must not. Returns the change due.
   */
  private async applyTenders(
    tx: Tx,
    user: AuthenticatedUser,
    saleId: string,
    patientId: string | null,
    total: Prisma.Decimal,
    alreadyPaid: Prisma.Decimal,
    tenders: TenderInput[],
    allowed: Set<string>,
    soldGiftCards: boolean,
  ) {
    let paid = alreadyPaid;
    let change = ZERO;
    for (const tender of tenders) {
      if (!allowed.has(tender.method)) throw new BadRequestException(`"${tender.method}" isn't one of your payment methods.`);
      let amount = cents(D(tender.amount));
      if (amount.lte(0)) continue;
      const owed = total.minus(paid);
      if (owed.lte(0)) throw new BadRequestException("This sale is already paid in full.");
      if (amount.gt(owed)) {
        if (tender.method !== "CASH") throw new BadRequestException(`That's more than the ${await moneyFor(tx, user.organizationId, owed)} still owed.`);
        change = change.plus(amount.minus(owed));
        amount = owed;
      }
      let giftCardId: string | null = null;
      let creditMemoId: string | null = null;
      if (tender.method === "GIFT_CARD") {
        if (soldGiftCards) throw new BadRequestException("A gift card can't be paid for with another gift card.");
        const card = await redeemGiftCard(tx, { organizationId: user.organizationId, code: tender.giftCardCode ?? "", amount, userId: user.id, saleId });
        giftCardId = card.id;
      } else if (tender.method === "ACCOUNT_CREDIT") {
        if (!patientId) throw new BadRequestException("Account credit belongs to a patient. Choose the patient first.");
        const memo = await tx.creditMemo.findFirst({ where: { id: tender.creditMemoId ?? "", organizationId: user.organizationId, patientId, status: "ACTIVE" } });
        if (!memo) throw new BadRequestException("Choose one of the patient's account credits.");
        const taken = await tx.creditMemo.updateMany({ where: { id: memo.id, balance: { gte: amount } }, data: { balance: { decrement: amount } } });
        if (taken.count !== 1) throw new BadRequestException(`That credit only has ${await moneyFor(tx, user.organizationId, memo.balance)} left.`);
        creditMemoId = memo.id;
      }
      await tx.saleTender.create({
        data: { organizationId: user.organizationId, saleId, method: tender.method, amount, reference: tender.reference?.trim() || null, giftCardId, creditMemoId, createdById: user.id },
      });
      paid = paid.plus(amount);
    }
    await tx.sale.update({ where: { id: saleId }, data: { paidAmount: paid, status: paid.gte(total) ? "PAID" : "OPEN" } });
    return change;
  }

  async addPayment(saleId: string, tenders: TenderInput[], user: AuthenticatedUser, ipAddress?: string) {
    this.requireSales(user);
    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { customPaymentMethods: true } });
    const allowed = new Set<string>([...BASE_PAYMENT_METHODS, ...customMethods(organization.customPaymentMethods)]);
    const change = await this.serializable(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id: saleId, organizationId: user.organizationId } });
      if (!sale) throw new NotFoundException("Sale not found.");
      if (sale.status !== "OPEN") throw new BadRequestException(sale.status === "PAID" ? "This sale is already paid." : "This sale was voided.");
      const result = await this.applyTenders(tx, user, sale.id, sale.patientId, D(sale.total), D(sale.paidAmount), tenders, allowed, false);
      await recordAudit(tx, user, "SALE_PAYMENT", "Sale", sale.id, { details: { methods: tenders.map((tender) => tender.method) }, ipAddress });
      return result;
    });
    return { ...(await this.getSale(saleId, user)), changeDue: out(change) };
  }

  /**
   * Voids a sale: stock goes back, gift card and credit payments are restored,
   * gift cards and packages it sold are cancelled. Refused if something it sold
   * has already been used. Same-day voids by the till; older ones by a manager.
   */
  async voidSale(saleId: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    this.requireSales(user);
    await this.serializable(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id: saleId, organizationId: user.organizationId }, include: { lines: true, tenders: true } });
      if (!sale) throw new NotFoundException("Sale not found.");
      if (sale.status === "VOID") throw new BadRequestException("This sale is already voided.");
      if (Date.now() - sale.soldAt.getTime() > DAY && !this.can(user, Permission.CatalogManage)) {
        throw new ForbiddenException("Sales older than a day can only be voided by an administrator or billing staff.");
      }
      const cards = await tx.giftCard.findMany({ where: { organizationId: user.organizationId, saleId: sale.id } });
      if (cards.some((card) => !D(card.balance).equals(D(card.initialAmount)))) throw new BadRequestException("A gift card from this sale has been used, so the sale can't be voided.");
      const packages = await tx.patientPackage.findMany({ where: { organizationId: user.organizationId, saleId: sale.id }, include: { redemptions: { select: { id: true } } } });
      if (packages.some((pkg) => pkg.redemptions.length)) throw new BadRequestException("A visit has already been used from a package in this sale. Undo that first.");
      const memos = await tx.creditMemo.findMany({ where: { organizationId: user.organizationId, saleId: sale.id } });
      if (memos.some((memo) => !D(memo.balance).equals(D(memo.amount)))) throw new BadRequestException("Account credit from this sale has been spent.");

      for (const line of sale.lines.filter((candidate) => candidate.kind === "PRODUCT" && candidate.refId)) {
        const product = await tx.product.findFirst({ where: { id: line.refId!, organizationId: user.organizationId }, select: { kind: true } });
        if (product?.kind !== "PRODUCT") continue;
        await tx.product.update({ where: { id: line.refId! }, data: { stock: { increment: line.quantity } } });
        await tx.stockMovement.create({ data: { organizationId: user.organizationId, productId: line.refId!, change: line.quantity, reason: "RETURN", saleId: sale.id, note: "Sale voided", createdById: user.id } });
      }
      for (const tender of sale.tenders) {
        if (tender.giftCardId) await restoreGiftCard(tx, { organizationId: user.organizationId, giftCardId: tender.giftCardId, amount: D(tender.amount), userId: user.id, saleId: sale.id, note: "Sale voided" });
        if (tender.creditMemoId) await tx.creditMemo.update({ where: { id: tender.creditMemoId }, data: { balance: { increment: D(tender.amount) } } });
      }
      for (const card of cards) {
        await tx.giftCard.update({ where: { id: card.id }, data: { status: "VOID", balance: 0 } });
        await tx.giftCardTransaction.create({ data: { organizationId: user.organizationId, giftCardId: card.id, amount: D(card.balance).negated(), kind: "VOID", saleId: sale.id, note: "Sale voided", createdById: user.id } });
      }
      if (packages.length) await tx.patientPackage.updateMany({ where: { id: { in: packages.map((pkg) => pkg.id) } }, data: { status: "CANCELLED", cancelledAt: new Date(), nextDueAt: null } });
      if (memos.length) await tx.creditMemo.updateMany({ where: { id: { in: memos.map((memo) => memo.id) } }, data: { status: "VOID", balance: 0 } });
      await tx.sale.update({ where: { id: sale.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: reason.trim() } });
      await recordAudit(tx, user, "SALE_VOIDED", "Sale", sale.id, { details: { number: sale.number, reason: reason.trim() }, ipAddress });
    });
    return this.getSale(saleId, user);
  }

  async listSales(user: AuthenticatedUser, filter: { from?: string; to?: string; status?: string; patientId?: string; after?: string }) {
    this.requireSalesRead(user);
    const { start, end } = await this.period(user.organizationId, filter.from, filter.to);
    const where: Prisma.SaleWhereInput = {
      NOT: { id: filter.after },
      organizationId: user.organizationId,
      ...(filter.status && { status: filter.status }),
      ...(filter.patientId && { patientId: filter.patientId }),
      ...((start || end) && { soldAt: { ...(start && { gte: start }), ...(end && { lt: end }) } }),
    };
    const page = await pageAfter(this.prisma.sale, user.organizationId, filter.after);
    const sales = await this.prisma.sale.findMany({ where, orderBy: [{ soldAt: "desc" }, { id: "desc" }], ...page, include: { lines: { select: { description: true, quantity: true } } } });
    return sales.map((sale) => ({
      id: sale.id,
      number: sale.number,
      kind: sale.kind,
      status: sale.status,
      soldAt: sale.soldAt,
      patientId: sale.patientId,
      customerName: sale.customerName,
      items: sale.lines.map((line) => (line.quantity > 1 ? `${line.quantity} × ${line.description}` : line.description)).join(", "),
      total: out(sale.total),
      paid: out(sale.paidAmount),
      owed: out(sale.status === "VOID" ? ZERO : D(sale.total).minus(sale.paidAmount)),
    }));
  }

  async getSale(id: string, user: AuthenticatedUser) {
    const portal = user.role === UserRole.PATIENT;
    if (!portal) this.requireSalesRead(user);
    const sale = await this.prisma.sale.findFirst({ where: { id, organizationId: user.organizationId }, include: { lines: true, tenders: { orderBy: { createdAt: "asc" } } } });
    if (!sale) throw new NotFoundException("Sale not found.");
    if (portal) {
      const own = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
      if (!own || sale.patientId !== own.id) throw new NotFoundException("Sale not found.");
    }
    const userIds = [sale.createdById, sale.tipUserId, ...sale.tenders.map((tender) => tender.createdById)].filter((value): value is string => Boolean(value));
    const [people, practice, cards] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: userIds }, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } }),
      this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { name: true, streetAddress: true, city: true, region: true, postalCode: true, phone: true, taxId: true } }),
      this.prisma.giftCard.findMany({ where: { organizationId: user.organizationId, saleId: sale.id }, select: { id: true, code: true, recipientName: true, status: true } }),
    ]);
    const name = (userId: string | null) => {
      const person = people.find((candidate) => candidate.id === userId);
      return person ? `${person.firstName} ${person.lastName}` : null;
    };
    return {
      id: sale.id,
      number: sale.number,
      kind: sale.kind,
      status: sale.status,
      soldAt: sale.soldAt,
      patientId: sale.patientId,
      customerName: sale.customerName,
      practice,
      lines: sale.lines.map((line) => ({
        kind: line.kind,
        description: line.description,
        quantity: line.quantity,
        unitPrice: out(line.unitPrice),
        discount: out(line.discount),
        taxRate: Number(line.taxRate),
        tax: out(line.tax),
        total: out(line.total),
        // Shown to staff and to the patient who bought it, so it can be passed on.
        giftCardCode: line.kind === "GIFT_CARD" ? cards.find((card) => card.id === line.refId)?.code ?? null : null,
      })),
      subtotal: out(sale.subtotal),
      discountTotal: out(sale.discountTotal),
      discountReason: sale.discountReason,
      taxTotal: out(sale.taxTotal),
      tipAmount: out(sale.tipAmount),
      tipFor: portal ? null : name(sale.tipUserId),
      total: out(sale.total),
      paid: out(sale.paidAmount),
      owed: out(sale.status === "VOID" ? ZERO : D(sale.total).minus(sale.paidAmount)),
      tenders: sale.tenders.map((tender) => ({ method: tender.method, amount: out(tender.amount), reference: tender.reference, at: tender.createdAt, by: portal ? null : name(tender.createdById) })),
      soldBy: portal ? null : name(sale.createdById),
      notes: portal ? null : sale.notes,
      voidedAt: sale.voidedAt,
      voidReason: sale.voidReason,
    };
  }

  /** Daily close-out style summary: takings by method, by item type, tax, tips, discounts. */
  async report(user: AuthenticatedUser, from: string, to: string) {
    if (!this.can(user, Permission.CatalogManage) && !this.can(user, Permission.ReportsFinancial) && !this.can(user, Permission.SalesWrite)) {
      throw new ForbiddenException("You do not have access to sales reports.");
    }
    const { start, end } = await this.period(user.organizationId, from, to);
    const [sales, tenders, cards] = await Promise.all([
      this.prisma.sale.findMany({ where: { organizationId: user.organizationId, soldAt: { gte: start, lt: end }, status: { not: "VOID" } }, include: { lines: true } }),
      this.prisma.saleTender.findMany({ where: { organizationId: user.organizationId, createdAt: { gte: start, lt: end }, sale: { status: { not: "VOID" } } } }),
      this.prisma.giftCard.aggregate({ where: { organizationId: user.organizationId, status: "ACTIVE" }, _sum: { balance: true }, _count: true }),
    ]);
    const byMethod = new Map<string, Prisma.Decimal>();
    for (const tender of tenders) byMethod.set(tender.method, (byMethod.get(tender.method) ?? ZERO).plus(tender.amount));
    const byKind = new Map<string, { count: number; total: Prisma.Decimal }>();
    for (const line of sales.flatMap((sale) => sale.lines)) {
      const entry = byKind.get(line.kind) ?? { count: 0, total: ZERO };
      entry.count += line.quantity;
      entry.total = entry.total.plus(D(line.total).minus(line.tax));
      byKind.set(line.kind, entry);
    }
    const tipsBy = new Map<string, Prisma.Decimal>();
    for (const sale of sales.filter((candidate) => D(candidate.tipAmount).gt(0) && candidate.tipUserId)) tipsBy.set(sale.tipUserId!, (tipsBy.get(sale.tipUserId!) ?? ZERO).plus(sale.tipAmount));
    const people = await this.prisma.user.findMany({ where: { id: { in: [...tipsBy.keys()] }, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } });
    const productTotals = new Map<string, { name: string; quantity: number; total: Prisma.Decimal }>();
    for (const line of sales.flatMap((sale) => sale.lines).filter((candidate) => candidate.kind === "PRODUCT")) {
      const entry = productTotals.get(line.description) ?? { name: line.description, quantity: 0, total: ZERO };
      entry.quantity += line.quantity;
      entry.total = entry.total.plus(D(line.total).minus(line.tax));
      productTotals.set(line.description, entry);
    }
    const sumOf = (field: "total" | "taxTotal" | "tipAmount" | "discountTotal" | "paidAmount") => sales.reduce((total, sale) => total.plus(sale[field]), ZERO);
    return {
      from,
      to,
      sales: sales.length,
      grossSales: out(sumOf("total")),
      discounts: out(sumOf("discountTotal")),
      tax: out(sumOf("taxTotal")),
      tips: out(sumOf("tipAmount")),
      collected: out(tenders.reduce((total, tender) => total.plus(tender.amount), ZERO)),
      outstanding: out(sales.reduce((total, sale) => total.plus(D(sale.total).minus(sale.paidAmount)), ZERO)),
      byMethod: [...byMethod.entries()].map(([method, total]) => ({ method, total: out(total) })).sort((a, b) => Number(b.total) - Number(a.total)),
      byKind: [...byKind.entries()].map(([kind, entry]) => ({ kind, count: entry.count, total: out(entry.total) })),
      tipsByStaff: [...tipsBy.entries()].map(([userId, total]) => {
        const person = people.find((candidate) => candidate.id === userId);
        return { userId, name: person ? `${person.firstName} ${person.lastName}` : "Former staff", total: out(total) };
      }),
      topProducts: [...productTotals.values()].sort((a, b) => b.total.comparedTo(a.total)).slice(0, 10).map((entry) => ({ ...entry, total: out(entry.total) })),
      giftCardLiability: { cards: cards._count, outstanding: out(D(cards._sum.balance)) },
    };
  }

  /* ---------- Gift cards ---------- */

  async listGiftCards(user: AuthenticatedUser, query?: string, after?: string) {
    this.requireSales(user);
    const code = query ? normalizeGiftCardCode(query) : null;
    const cards = await this.prisma.giftCard.findMany({
      where: {
        NOT: { id: after },
        organizationId: user.organizationId,
        ...(query && (code ? { code } : { OR: [{ recipientName: { contains: query, mode: "insensitive" } }, { code: { contains: query.toUpperCase() } }] })),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(await pageAfter(this.prisma.giftCard, user.organizationId, after)),
    });
    const patientIds = cards.map((card) => card.purchaserPatientId).filter((value): value is string => Boolean(value));
    const patients = await this.prisma.patient.findMany({ where: { organizationId: user.organizationId, id: { in: patientIds } }, select: { id: true, firstName: true, lastName: true } });
    return cards.map((card) => {
      const buyer = patients.find((patient) => patient.id === card.purchaserPatientId);
      return {
        id: card.id,
        code: card.code,
        initialAmount: out(card.initialAmount),
        balance: out(card.balance),
        status: card.status,
        recipientName: card.recipientName,
        purchaser: buyer ? { id: buyer.id, name: `${buyer.firstName} ${buyer.lastName}` } : null,
        expiresAt: card.expiresAt,
        createdAt: card.createdAt,
      };
    });
  }

  async giftCardDetail(id: string, user: AuthenticatedUser) {
    this.requireSales(user);
    const card = await this.prisma.giftCard.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!card) throw new NotFoundException("Gift card not found.");
    const history = await this.prisma.giftCardTransaction.findMany({ where: { organizationId: user.organizationId, giftCardId: id }, orderBy: { createdAt: "asc" } });
    return { ...card, initialAmount: out(card.initialAmount), balance: out(card.balance), history: history.map((row) => ({ ...row, amount: out(row.amount) })) };
  }

  async voidGiftCard(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    this.requireCatalog(user);
    await this.prisma.$transaction(async (tx) => {
      const card = await tx.giftCard.findFirst({ where: { id, organizationId: user.organizationId } });
      if (!card) throw new NotFoundException("Gift card not found.");
      if (card.status === "VOID") throw new BadRequestException("This gift card is already cancelled.");
      await tx.giftCard.update({ where: { id }, data: { status: "VOID", balance: 0 } });
      await tx.giftCardTransaction.create({ data: { organizationId: user.organizationId, giftCardId: id, amount: D(card.balance).negated(), kind: "VOID", note: reason.trim(), createdById: user.id } });
      await recordAudit(tx, user, "GIFT_CARD_VOIDED", "GiftCard", id, { details: { reason: reason.trim(), balance: out(card.balance) }, ipAddress });
    });
    return this.giftCardDetail(id, user);
  }

  /** Balance check by code, for staff and for patients in the portal. */
  async giftCardBalance(code: string, user: AuthenticatedUser) {
    const normalized = normalizeGiftCardCode(code);
    if (!normalized) throw new BadRequestException("Enter the 12-character gift card code.");
    const card = await this.prisma.giftCard.findFirst({ where: { organizationId: user.organizationId, code: normalized }, select: { balance: true, status: true, expiresAt: true } });
    if (!card) throw new NotFoundException("No gift card has that code.");
    const expired = Boolean(card.expiresAt && card.expiresAt < new Date());
    return { code: normalized, balance: out(card.status === "ACTIVE" && !expired ? card.balance : ZERO), status: expired ? "EXPIRED" : card.status, expiresAt: card.expiresAt };
  }

  /* ---------- Account credit ---------- */

  async issueCredit(input: { patientId: string; amount: number; reason: string }, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.can(user, Permission.CatalogManage) && !this.can(user, Permission.RefundsIssue)) throw new ForbiddenException("Only administrators and billing staff can issue account credit.");
    await this.patientOf(user.organizationId, input.patientId);
    const amount = cents(D(input.amount));
    const currency = await currencyOf(this.prisma, user.organizationId);
    if (amount.lte(0) || amount.gt(limitIn(currency, 5000))) {
      throw new BadRequestException(`Credit must be more than zero, up to ${moneyText(limitIn(currency, 5000), currency)}.`);
    }
    return this.prisma.$transaction(async (tx) => {
      const memo = await tx.creditMemo.create({ data: { organizationId: user.organizationId, patientId: input.patientId, amount, balance: amount, reason: input.reason.trim(), createdById: user.id } });
      await recordAudit(tx, user, "CREDIT_MEMO_ISSUED", "CreditMemo", memo.id, { details: { amount: out(amount), reason: input.reason.trim() }, ipAddress });
      return { ...memo, amount: out(memo.amount), balance: out(memo.balance) };
    });
  }

  async voidCredit(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.can(user, Permission.CatalogManage) && !this.can(user, Permission.RefundsIssue)) throw new ForbiddenException("Only administrators and billing staff can cancel account credit.");
    return this.prisma.$transaction(async (tx) => {
      const memo = await tx.creditMemo.findFirst({ where: { id, organizationId: user.organizationId } });
      if (!memo) throw new NotFoundException("Credit not found.");
      if (memo.status === "VOID") throw new BadRequestException("This credit is already cancelled.");
      const updated = await tx.creditMemo.update({ where: { id }, data: { status: "VOID", balance: 0 } });
      await recordAudit(tx, user, "CREDIT_MEMO_VOIDED", "CreditMemo", id, { details: { reason: reason.trim(), remaining: out(memo.balance) }, ipAddress });
      return { ...updated, amount: out(updated.amount), balance: out(updated.balance) };
    });
  }

  /* ---------- Packages and memberships ---------- */

  private async activeMembership(organizationId: string, patientId: string) {
    return this.prisma.patientPackage.findFirst({ where: { organizationId, patientId, kind: "MEMBERSHIP", status: "ACTIVE" } });
  }

  private async presentPackages(organizationId: string, patientId: string) {
    const rows = await this.prisma.patientPackage.findMany({
      where: { organizationId, patientId },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: { redemptions: { select: { id: true, appointmentId: true, createdAt: true }, orderBy: { createdAt: "desc" } } },
    });
    const now = new Date();
    return rows.map((row) => {
      const counted = row.kind === "MEMBERSHIP" ? row.redemptions.filter((redemption) => row.periodStart && redemption.createdAt >= row.periodStart) : row.redemptions;
      const expired = row.status === "ACTIVE" && row.expiresAt !== null && row.expiresAt < now;
      return {
        id: row.id,
        kind: row.kind,
        name: row.name,
        price: out(row.price),
        status: expired ? "EXPIRED" : row.status,
        visitType: row.visitType,
        visitsTotal: row.visitsTotal,
        visitsUsed: counted.length,
        visitsLeft: row.visitsTotal === null ? null : Math.max(0, row.visitsTotal - counted.length),
        discountPercent: row.discountPercent === null ? null : Number(row.discountPercent),
        billingInterval: row.billingInterval,
        startsAt: row.startsAt,
        expiresAt: row.expiresAt,
        nextDueAt: row.nextDueAt,
        periodStart: row.periodStart,
        redemptions: row.redemptions.slice(0, 20),
      };
    });
  }

  /** Everything a patient holds at the desk: packages, membership, credit, gift cards bought, unpaid sales. */
  async wallet(patientId: string, user: AuthenticatedUser) {
    this.requireStaffRead(user);
    await this.patientOf(user.organizationId, patientId);
    const wallet = await this.walletFor(user.organizationId, patientId, false);
    const money = [Permission.SalesWrite, Permission.CatalogManage, Permission.InvoicesRead, Permission.ReportsFinancial].some((permission) => this.can(user, permission));
    // Clinicians see packages (to know what a visit is covered by), not money.
    return money ? wallet : { ...wallet, credits: [], creditAvailable: null, giftCards: [], owed: null, sales: [] };
  }

  async myWallet(user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("No patient record is linked to this account.");
    const [wallet, canPayOnline] = await Promise.all([
      this.walletFor(user.organizationId, patient.id, true),
      this.onlinePayments.isAvailable(user.organizationId),
    ]);
    return { ...wallet, canPayOnline };
  }

  private async walletFor(organizationId: string, patientId: string, portal: boolean) {
    const [packages, credits, cards, sales] = await Promise.all([
      this.presentPackages(organizationId, patientId),
      this.prisma.creditMemo.findMany({ where: { organizationId, patientId }, orderBy: { createdAt: "desc" } }),
      this.prisma.giftCard.findMany({ where: { organizationId, purchaserPatientId: patientId }, orderBy: { createdAt: "desc" } }),
      this.prisma.sale.findMany({ where: { organizationId, patientId }, orderBy: { soldAt: "desc" } }),
    ]);
    const open = sales.filter((sale) => sale.status === "OPEN");
    return {
      packages,
      credits: credits.map((memo) => ({ id: memo.id, amount: out(memo.amount), balance: out(memo.balance), reason: portal ? null : memo.reason, status: memo.status, createdAt: memo.createdAt })),
      creditAvailable: out(credits.filter((memo) => memo.status === "ACTIVE").reduce((total, memo) => total.plus(memo.balance), ZERO)),
      giftCards: cards.map((card) => ({ id: card.id, code: card.code, initialAmount: out(card.initialAmount), balance: out(card.balance), status: card.status, recipientName: card.recipientName, createdAt: card.createdAt })),
      owed: out(open.reduce((total, sale) => total.plus(D(sale.total).minus(sale.paidAmount)), ZERO)),
      sales: sales.map((sale) => ({ id: sale.id, number: sale.number, kind: sale.kind, status: sale.status, soldAt: sale.soldAt, total: out(sale.total), owed: out(sale.status === "VOID" ? ZERO : D(sale.total).minus(sale.paidAmount)) })),
    };
  }

  async cancelMembership(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.requireSales(user);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.patientPackage.findFirst({ where: { id, organizationId: user.organizationId } });
      if (!row) throw new NotFoundException("Package or membership not found.");
      if (row.status !== "ACTIVE") throw new BadRequestException("It's not active.");
      await tx.patientPackage.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), nextDueAt: null } });
      await recordAudit(tx, user, row.kind === "MEMBERSHIP" ? "MEMBERSHIP_CANCELLED" : "PACKAGE_CANCELLED", "PatientPackage", id, { ipAddress });
      return { cancelled: true };
    });
  }

  /** Packages or membership that can cover this appointment, and the one already used. */
  async appointmentOptions(appointmentId: string, user: AuthenticatedUser) {
    this.requireStaffRead(user);
    const appointment = await this.prisma.appointment.findFirst({ where: { id: appointmentId, organizationId: user.organizationId }, select: { id: true, patientId: true, visitType: true } });
    if (!appointment) throw new NotFoundException("Appointment not found.");
    const [packages, existing] = await Promise.all([
      this.presentPackages(user.organizationId, appointment.patientId),
      this.prisma.packageRedemption.findFirst({ where: { organizationId: user.organizationId, appointmentId }, include: { patientPackage: { select: { id: true, name: true, kind: true } } } }),
    ]);
    const usable = packages.filter((pkg) => pkg.status === "ACTIVE" && (pkg.visitsLeft === null ? false : pkg.visitsLeft > 0) && (!pkg.visitType || pkg.visitType === appointment.visitType));
    return {
      redeemed: existing ? { packageId: existing.patientPackage.id, name: existing.patientPackage.name, kind: existing.patientPackage.kind, at: existing.createdAt } : null,
      options: usable.map((pkg) => ({ id: pkg.id, name: pkg.name, kind: pkg.kind, visitsLeft: pkg.visitsLeft, expiresAt: pkg.expiresAt })),
    };
  }

  async redeem(appointmentId: string, patientPackageId: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.can(user, Permission.SalesWrite) && !this.can(user, Permission.AppointmentsWrite)) throw new ForbiddenException("You can't apply packages to visits.");
    await this.serializable(async (tx) => {
      const appointment = await tx.appointment.findFirst({ where: { id: appointmentId, organizationId: user.organizationId }, select: { id: true, patientId: true, visitType: true, status: true } });
      if (!appointment) throw new NotFoundException("Appointment not found.");
      if (appointment.status === AppointmentStatus.CANCELLED) throw new BadRequestException("This visit was cancelled.");
      const pkg = await tx.patientPackage.findFirst({ where: { id: patientPackageId, organizationId: user.organizationId, patientId: appointment.patientId } });
      if (!pkg || pkg.status !== "ACTIVE") throw new BadRequestException("That package or membership isn't active for this patient.");
      if (pkg.expiresAt && pkg.expiresAt < new Date()) throw new BadRequestException("That package has expired.");
      if (pkg.visitType && pkg.visitType !== appointment.visitType) throw new BadRequestException("That package doesn't cover this type of visit.");
      if (pkg.visitsTotal === null) throw new BadRequestException("This membership doesn't include visits.");
      const used = await tx.packageRedemption.count({
        where: { organizationId: user.organizationId, patientPackageId: pkg.id, ...(pkg.kind === "MEMBERSHIP" && pkg.periodStart ? { createdAt: { gte: pkg.periodStart } } : {}) },
      });
      if (used >= pkg.visitsTotal) throw new BadRequestException(pkg.kind === "MEMBERSHIP" ? "All visits for this membership period are used." : "All visits in this package are used.");
      try {
        await tx.packageRedemption.create({ data: { organizationId: user.organizationId, patientPackageId: pkg.id, appointmentId, createdById: user.id } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A package is already applied to this visit.");
        throw error;
      }
      if (pkg.kind === "PACKAGE" && used + 1 >= pkg.visitsTotal) await tx.patientPackage.update({ where: { id: pkg.id }, data: { status: "USED_UP" } });
      await recordAudit(tx, user, "PACKAGE_REDEEMED", "PatientPackage", pkg.id, { details: { appointmentId }, ipAddress });
    });
    return this.appointmentOptions(appointmentId, user);
  }

  async undoRedeem(appointmentId: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!this.can(user, Permission.SalesWrite) && !this.can(user, Permission.AppointmentsWrite)) throw new ForbiddenException("You can't change packages on visits.");
    await this.prisma.$transaction(async (tx) => {
      const redemption = await tx.packageRedemption.findFirst({ where: { organizationId: user.organizationId, appointmentId }, include: { patientPackage: true } });
      if (!redemption) throw new NotFoundException("No package is applied to this visit.");
      await tx.packageRedemption.delete({ where: { id: redemption.id } });
      if (redemption.patientPackage.status === "USED_UP") await tx.patientPackage.update({ where: { id: redemption.patientPackageId }, data: { status: "ACTIVE" } });
      await recordAudit(tx, user, "PACKAGE_REDEMPTION_UNDONE", "PatientPackage", redemption.patientPackageId, { details: { appointmentId }, ipAddress });
    });
    return this.appointmentOptions(appointmentId, user);
  }

  /* ---------- Automation: membership dues and package expiry ---------- */

  /** Raises dues for memberships that have reached their next due date and expires old packages. */
  async runMembershipDues(organizationId: string, now = new Date()) {
    const expired = await this.prisma.patientPackage.updateMany({
      where: { organizationId, kind: "PACKAGE", status: "ACTIVE", expiresAt: { lt: now } },
      data: { status: "EXPIRED" },
    });
    const due = await this.prisma.patientPackage.findMany({ where: { organizationId, kind: "MEMBERSHIP", status: "ACTIVE", nextDueAt: { lte: now } } });
    let raised = 0;
    for (const membership of due) {
      const offer = await this.prisma.packageOffer.findFirst({ where: { id: membership.offerId, organizationId }, select: { price: true, taxRate: true, name: true } });
      const price = D(offer?.price ?? membership.price);
      const taxRate = D(offer?.taxRate ?? 0);
      const tax = cents(price.times(taxRate).dividedBy(100));
      const patient = await this.prisma.patient.findFirst({ where: { id: membership.patientId, organizationId }, select: { firstName: true, lastName: true, userId: true } });
      if (!patient) continue;
      const created = await this.serializable(async (tx) => {
        // Claim this period first so a second run can't raise it twice.
        const claimed = await tx.patientPackage.updateMany({
          where: { id: membership.id, status: "ACTIVE", nextDueAt: membership.nextDueAt },
          data: { periodStart: membership.nextDueAt, nextDueAt: addInterval(membership.nextDueAt!, membership.billingInterval) },
        });
        if (claimed.count !== 1) return null;
        const sequence = await tx.organization.update({ where: { id: organizationId }, data: { saleSequence: { increment: 1 } }, select: { saleSequence: true } });
        const sale = await tx.sale.create({
          data: {
            organizationId,
            number: `S-${String(sequence.saleSequence).padStart(6, "0")}`,
            patientId: membership.patientId,
            customerName: `${patient.firstName} ${patient.lastName}`,
            kind: "DUES",
            subtotal: price,
            taxTotal: tax,
            total: price.plus(tax),
            patientPackageId: membership.id,
            createdById: "system",
          },
        });
        const periodLabel = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(membership.nextDueAt!);
        await tx.saleLine.create({
          data: { organizationId, saleId: sale.id, kind: "DUES", refId: membership.id, description: `${membership.name} dues (${periodLabel})`, quantity: 1, unitPrice: price, taxRate, tax, total: price.plus(tax) },
        });
        return sale;
      });
      if (!created) continue;
      raised += 1;
      if (patient.userId) {
        await this.notifications.notifyUser(organizationId, patient.userId, {
          type: "MEMBERSHIP_DUES",
          title: `Your ${membership.name} dues of ${await moneyFor(this.prisma, organizationId, created.total)} are due`,
          body: "If autopay is on for this membership, we'll charge your saved card. Otherwise, see My Account for ways to pay, or call the practice.",
          link: "/dashboard/patient/wallet",
        });
      }
    }
    return {
      items: raised + expired.count,
      summary: raised || expired.count ? `Raised dues for ${raised} membership${raised === 1 ? "" : "s"}; ${expired.count} package${expired.count === 1 ? "" : "s"} expired.` : "No dues were due and no packages expired.",
    };
  }

  /** Unpaid desk sales per patient, for balance reminders. */
  async openSaleBalances(organizationId: string) {
    const open = await this.prisma.sale.findMany({ where: { organizationId, status: "OPEN", patientId: { not: null } }, select: { patientId: true, total: true, paidAmount: true, soldAt: true } });
    const byPatient = new Map<string, { owed: Prisma.Decimal; oldest: Date }>();
    for (const sale of open) {
      const entry = byPatient.get(sale.patientId!) ?? { owed: ZERO, oldest: sale.soldAt };
      entry.owed = entry.owed.plus(D(sale.total).minus(sale.paidAmount));
      if (sale.soldAt < entry.oldest) entry.oldest = sale.soldAt;
      byPatient.set(sale.patientId!, entry);
    }
    return byPatient;
  }
}
