// API › Access › organization · business logic (service) · used by: Admin › Hospital Settings
// What it does: How many rupees a dollar is worth, so amounts can also be shown in the other currency.
import { BadGatewayException, BadRequestException, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import { AccountType, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { CURRENCIES } from "../../platform/common/currency";
import { PrismaService } from "../../platform/prisma/prisma.service";

/**
 * Free, with no account or key. The request has no hospital or patient information. Its
 * terms ask for a visible credit, which the website shows beside the rate.
 * https://www.exchangerate-api.com/docs/free
 */
const RATE_URL = "https://open.er-api.com/v6/latest/USD";
const SOURCE = "ExchangeRate-API";
/** An administrator chose to show one currency, so the daily update leaves it that way. */
const OFF = "OFF";
/** The same range as the database rule. */
const MIN = 10;
const MAX = 10_000;

/** How many rupees a dollar is worth, so amounts can also be shown in the other currency. */
@Injectable()
export class ExchangeRateService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ExchangeRateService.name);
  /** Their rate changes once a day, so one answer is enough for everyone for an hour. */
  private latest: { rate: number; at: Date; fetchedAt: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Never delays or stops the API from starting. */
  onApplicationBootstrap() {
    void this.updateAutomatic();
  }

  /**
   * Keeps both currencies showing without any setup. Rates that an administrator typed or
   * turned off are never changed. If the download fails, the older rate and its date stay.
   */
  @Cron("0 20 */6 * * *", { name: "exchange-rates" })
  async updateAutomatic(): Promise<number> {
    try {
      const automatic = { OR: [{ pkrRateSource: null }, { pkrRateSource: SOURCE }] };
      // Their rate changes once a day, so nothing is downloaded while it's still new.
      const due = { AND: [automatic, { OR: [{ pkrRateAt: null }, { pkrRateAt: { lt: new Date(Date.now() - 24 * 3_600_000) } }] }] };
      if (!(await this.prisma.organization.count({ where: due }))) return 0;
      if (!this.latest || Date.now() - this.latest.fetchedAt > 3_600_000) this.latest = await this.download();
      const updated = await this.prisma.organization.updateMany({
        // Checked again here, so a rate typed during the download is kept.
        where: due,
        data: { pkrPerUsd: new Prisma.Decimal(this.latest.rate).toDecimalPlaces(4), pkrRateAt: this.latest.at, pkrRateSource: SOURCE },
      });
      return updated.count;
    } catch (error) {
      this.logger.warn(`The daily exchange rate update didn't finish: ${error instanceof Error ? error.name : "unknown"}`);
      return 0;
    }
  }

  /** Package prices for the public website, with the other currency already worked out. */
  async packagePrices() {
    const [plans, rated] = await Promise.all([
      this.prisma.packagePlan.findMany({ where: { type: { not: AccountType.PLATFORM } } }),
      this.prisma.organization.findFirst({ where: { pkrRateSource: SOURCE, pkrPerUsd: { not: null } }, orderBy: { pkrRateAt: "desc" }, select: { pkrPerUsd: true } }),
    ]);
    const rate = rated?.pkrPerUsd ?? null;
    const convert = (value: Prisma.Decimal, currency: string) => (currency === "USD" ? value.times(rate!) : value.dividedBy(rate!)).toFixed(2);
    return {
      packages: plans.map((plan) => ({
        type: plan.type,
        currency: plan.currency,
        monthly: plan.monthlyPrice.toFixed(2),
        yearly: plan.yearlyPrice.toFixed(2),
        other: rate && (CURRENCIES as readonly string[]).includes(plan.currency)
          ? { currency: plan.currency === "USD" ? "PKR" : "USD", monthly: convert(plan.monthlyPrice, plan.currency), yearly: convert(plan.yearlyPrice, plan.currency) }
          : null,
      })),
      rateCredit: Boolean(rate),
    };
  }

  /** A rate typed by an administrator. Null hides the other currency. */
  async set(rate: number | null, user: AuthenticatedUser, ipAddress?: string) {
    if (rate !== null && (!Number.isFinite(rate) || rate < MIN || rate > MAX)) {
      throw new BadRequestException("Enter how many rupees one US dollar is worth, from 10 to 10,000.");
    }
    return this.save(rate === null ? null : { rate, at: new Date(), source: "MANUAL" }, user, ipAddress);
  }

  /** Today's rate from the free service. */
  async refresh(user: AuthenticatedUser, ipAddress?: string) {
    if (!this.latest || Date.now() - this.latest.fetchedAt > 3_600_000) this.latest = await this.download();
    return this.save({ rate: this.latest.rate, at: this.latest.at, source: SOURCE }, user, ipAddress);
  }

  private async download() {
    const failed = () => new BadGatewayException("The free exchange rate service couldn't be reached. Try again, or type the rate yourself.");
    let data: { result?: string; time_last_update_unix?: number; rates?: Record<string, number> };
    try {
      const response = await fetch(this.config.get<string>("EXCHANGE_RATE_URL") ?? RATE_URL, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = (await response.json()) as typeof data;
    } catch (error) {
      this.logger.warn(`Exchange rate download failed: ${String(error)}`);
      throw failed();
    }
    const rate = data.rates?.PKR;
    if (data.result !== "success" || typeof rate !== "number" || rate < MIN || rate > MAX || !data.time_last_update_unix) {
      this.logger.warn("The exchange rate service sent an answer that can't be used.");
      throw failed();
    }
    return { rate, at: new Date(data.time_last_update_unix * 1000), fetchedAt: Date.now() };
  }

  private async save(value: { rate: number; at: Date; source: string } | null, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id: user.organizationId },
        data: {
          pkrPerUsd: value ? new Prisma.Decimal(value.rate).toDecimalPlaces(4) : null,
          pkrRateAt: value?.at ?? null,
          pkrRateSource: value?.source ?? OFF,
        },
        select: { currency: true, pkrPerUsd: true, pkrRateAt: true, pkrRateSource: true },
      });
      await recordAudit(tx, user, "EXCHANGE_RATE_CHANGED", "Organization", user.organizationId, {
        details: { pkrPerUsd: updated.pkrPerUsd?.toString() ?? null, source: value?.source ?? null },
        ipAddress,
      });
      return updated;
    });
    return { ...row, pkrPerUsd: row.pkrPerUsd?.toString() ?? null };
  }
}
