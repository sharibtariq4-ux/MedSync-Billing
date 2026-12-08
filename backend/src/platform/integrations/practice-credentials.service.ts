// API › Platform › integrations · business logic (service) · used by: Admin
// What it does: Each practice's own Stripe and Twilio keys, stored encrypted.
import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AccountType, OrganizationStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../common/audit";
import { dataKey, decryptBuffer, encryptBuffer } from "../common/encryption";
import { PrismaService } from "../prisma/prisma.service";

export type StripeKeys = { secretKey: string; webhookSecret: string };
export type TwilioKeys = { accountSid: string; authToken: string; messagingServiceSid?: string; fromNumber?: string };
type Keys = { stripe_account: StripeKeys; twilio_account: TwilioKeys };
export type CredentialType = keyof Keys;

/** Keys plus whose account they belong to: the organization's id, or "server". */
export type Account<T> = { account: string; keys: T };
export const SERVER_ACCOUNT = "server";

/**
 * Each practice's own Stripe and Twilio keys, stored encrypted. A practice without its
 * own keys uses the server's keys, but only when that can't mix practices up: when it's
 * the only active organization, or it's the one named in INTEGRATIONS_ORGANIZATION.
 */
@Injectable()
export class PracticeCredentials {
  private readonly logger = new Logger(PracticeCredentials.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Null when card payments aren't set up. Charges use the practice's own currency. */
  async stripe(organizationId: string): Promise<Account<StripeKeys> | null> {
    const own = await this.own(organizationId, "stripe_account");
    if (own) return { account: organizationId, keys: own };
    const server = this.serverStripe();
    return server && (await this.mayUseServerKeys(organizationId)) ? { account: SERVER_ACCOUNT, keys: server } : null;
  }

  async twilio(organizationId: string): Promise<Account<TwilioKeys> | null> {
    const own = await this.own(organizationId, "twilio_account");
    if (own) return { account: organizationId, keys: own };
    const server = this.serverTwilio();
    return server && (await this.mayUseServerKeys(organizationId)) ? { account: SERVER_ACCOUNT, keys: server } : null;
  }

  serverStripe(): StripeKeys | null {
    const secretKey = this.config.get<string>("STRIPE_SECRET_KEY");
    const webhookSecret = this.config.get<string>("STRIPE_WEBHOOK_SECRET");
    return secretKey && webhookSecret ? { secretKey, webhookSecret } : null;
  }

  serverTwilio(): TwilioKeys | null {
    const accountSid = this.config.get<string>("TWILIO_ACCOUNT_SID");
    const authToken = this.config.get<string>("TWILIO_AUTH_TOKEN");
    const messagingServiceSid = this.config.get<string>("TWILIO_MESSAGING_SERVICE_SID") || undefined;
    const fromNumber = this.config.get<string>("TWILIO_FROM_NUMBER") || undefined;
    return accountSid && authToken && (messagingServiceSid || fromNumber) ? { accountSid, authToken, messagingServiceSid, fromNumber } : null;
  }

  /** The practice's own keys only (never the server's). */
  async own<T extends CredentialType>(organizationId: string, type: T): Promise<Keys[T] | null> {
    const row = await this.prisma.integrationConnection.findUnique({
      where: { organizationId_type: { organizationId, type } },
      select: { encryptedConfig: true },
    });
    if (!row?.encryptedConfig) return null;
    const key = dataKey(this.config.get<string>("DATA_ENCRYPTION_KEY"));
    try {
      if (!key) throw new Error("DATA_ENCRYPTION_KEY isn't set");
      return JSON.parse(decryptBuffer(Buffer.from(row.encryptedConfig, "base64"), key).toString("utf8")) as Keys[T];
    } catch (error) {
      // Never fall back to the server's account: money could go to the wrong practice.
      this.logger.error(`Stored ${type} keys for ${organizationId} can't be read: ${String(error)}`);
      throw new ServiceUnavailableException("This practice's saved account keys can't be read. Ask the server administrator to check DATA_ENCRYPTION_KEY.");
    }
  }

  /** Organizations that use the server's keys. */
  async serverOrganizations(type: CredentialType): Promise<string[]> {
    const rows = await this.prisma.organization.findMany({
      where: { status: OrganizationStatus.ACTIVE, integrations: { none: { type, encryptedConfig: { not: null } } } },
      select: { id: true },
    });
    const allowed = await Promise.all(rows.map(async (row) => ((await this.mayUseServerKeys(row.id)) ? row.id : null)));
    return allowed.filter((id): id is string => id !== null);
  }

  private async mayUseServerKeys(organizationId: string): Promise<boolean> {
    const named = this.config.get<string>("INTEGRATIONS_ORGANIZATION")?.trim();
    if (named) {
      return (await this.prisma.organization.count({ where: { id: organizationId, slug: named } })) === 1;
    }
    // The Super Admin's own workspace isn't a practice, so it doesn't count.
    return (await this.prisma.organization.count({
      where: { status: OrganizationStatus.ACTIVE, accountType: { not: AccountType.PLATFORM }, id: { not: organizationId } },
    })) === 0;
  }

  async save<T extends CredentialType>(type: T, keys: Keys[T], user: AuthenticatedUser, ipAddress?: string) {
    const key = dataKey(this.config.get<string>("DATA_ENCRYPTION_KEY"));
    if (!key) throw new BadRequestException("Keys can't be stored safely yet. Ask the server administrator to set DATA_ENCRYPTION_KEY, then try again.");
    const encryptedConfig = encryptBuffer(Buffer.from(JSON.stringify(keys), "utf8"), key).toString("base64");
    await this.prisma.$transaction(async (tx) => {
      await tx.integrationConnection.upsert({
        where: { organizationId_type: { organizationId: user.organizationId, type } },
        create: { organizationId: user.organizationId, type, status: "CONFIGURED", encryptedConfig },
        update: { status: "CONFIGURED", encryptedConfig, lastError: null },
      });
      await recordAudit(tx, user, "INTEGRATION_KEYS_SAVED", "Integration", type, { ipAddress });
    });
  }

  async remove(type: CredentialType, user: AuthenticatedUser, ipAddress?: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.integrationConnection.updateMany({
        where: { organizationId: user.organizationId, type },
        data: { status: "NOT_CONFIGURED", encryptedConfig: null },
      });
      await recordAudit(tx, user, "INTEGRATION_KEYS_REMOVED", "Integration", type, { ipAddress });
    });
  }
}
