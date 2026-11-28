import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthenticatedUser } from "../auth/auth.types";
import { recordAudit } from "../common/audit";
import { MailService } from "../mail/mail.service";
import { StripeService } from "../payments-online/stripe.service";
import { SmsService } from "../sms/sms.service";
import { PrismaService } from "../prisma/prisma.service";

export type IntegrationState = "CONNECTED" | "CONFIGURED" | "NOT_CONFIGURED" | "ERROR";

type Integration = {
  key: string;
  name: string;
  purpose: string;
  state: IntegrationState;
  environment: "PRODUCTION" | "TEST" | null;
  detail: string;
  /** What it takes to connect it: credentials, agreements, vendor choice. */
  requirements: string[];
};

const STARTED_AT = new Date();

/**
 * What the platform is connected to, and how it's running. States are derived from
 * the server's own configuration and checks; nothing is reported as connected unless
 * it is, and secret values are never returned.
 */
@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly stripe: StripeService,
    private readonly sms: SmsService,
  ) {}

  async integrations(user: AuthenticatedUser): Promise<Integration[]> {
    const [codeSets, stored] = await Promise.all([
      this.prisma.codeSetEntry.groupBy({ by: ["system", "version"], _count: { _all: true } }),
      this.prisma.integrationConnection.findMany({ where: { organizationId: user.organizationId } }),
    ]);
    const storedByType = new Map(stored.map((row) => [row.type, row]));
    const production = this.config.get<string>("NODE_ENV") === "production";
    const env = production ? "PRODUCTION" : "TEST";

    const vendor = (key: string, name: string, purpose: string, requirements: string[]): Integration => {
      const row = storedByType.get(key);
      return {
        key,
        name,
        purpose,
        state: row?.status === "CONNECTED" ? "CONNECTED" : row?.lastError ? "ERROR" : "NOT_CONFIGURED",
        environment: row ? (row.environment === "PRODUCTION" ? "PRODUCTION" : "TEST") : null,
        detail: row?.lastError ?? (row?.status === "CONNECTED" ? `Last checked ${row.lastCheckedAt?.toISOString() ?? "never"}` : "No vendor connected. MedSync records this work manually until one is."),
        requirements,
      };
    };

    return [
      {
        key: "email",
        name: "Email delivery (Resend)",
        purpose: "Sign-up verification codes, password resets, approval notices and contact-form forwarding.",
        state: this.mail.isConfigured() ? "CONFIGURED" : "NOT_CONFIGURED",
        environment: this.mail.isConfigured() ? env : null,
        detail: this.mail.isConfigured()
          ? "API key and sender address are set. Send a test email to confirm delivery."
          : "Not configured, so new self sign-ups can't verify their email.",
        requirements: ["RESEND_API_KEY and MAIL_FROM in the server environment", "A sending domain verified in Resend"],
      },
      {
        key: "ai",
        name: "AI assistant (Anthropic Claude)",
        purpose: "MedBot, the role-specific assistant.",
        state: this.config.get<string>("ANTHROPIC_API_KEY") ? "CONFIGURED" : "NOT_CONFIGURED",
        environment: this.config.get<string>("ANTHROPIC_API_KEY") ? env : null,
        detail: this.config.get<string>("ANTHROPIC_API_KEY")
          ? "An API key is present. The assistant isn't enabled yet; it arrives with the AI stage. Use demo data only until a BAA is signed."
          : "No API key set.",
        requirements: ["ANTHROPIC_API_KEY in the server environment", "A Business Associate Agreement before real patient data is sent"],
      },
      {
        key: "code_sets",
        name: "Code sets (CMS)",
        purpose: "ICD-10-CM and HCPCS Level II validation for coding and claims.",
        state: codeSets.length ? "CONNECTED" : "NOT_CONFIGURED",
        environment: null,
        detail: codeSets.length
          ? codeSets.map((set) => `${set.system} ${set.version} (${set._count._all.toLocaleString("en-US")} codes)`).join(" · ")
          : "Not loaded. Run the code-set import on the server.",
        requirements: ["Download the CMS files each release and run npm run codes:import", "CPT requires an AMA license and isn't loaded"],
      },
      vendor("clearinghouse", "Clearinghouse (claims)", "Electronic claim submission (837P), acknowledgements (277CA) and remittances (835).", [
        "A clearinghouse contract (e.g. Availity, Change Healthcare, Stedi)",
        "Payer enrollment for electronic claims and ERA",
        "A Business Associate Agreement",
      ]),
      vendor("eligibility", "Eligibility (270/271)", "Real-time insurance coverage checks.", [
        "Usually provided by the clearinghouse",
        "Payer enrollment where required",
      ]),
      {
        key: "payments",
        name: "Online card payments (Stripe)",
        purpose: "Patients pay their balance by card in the portal (Stripe Checkout); payments are recorded and applied automatically.",
        state: this.stripe.isConfigured() ? "CONFIGURED" : "NOT_CONFIGURED",
        environment: this.stripe.mode() === "live" ? "PRODUCTION" : this.stripe.isConfigured() ? "TEST" : null,
        detail: this.stripe.isConfigured()
          ? `Keys are set (${this.stripe.mode()} mode). Payments are recorded when Stripe calls the webhook.`
          : "Not configured, so patients pay at the desk.",
        requirements: [
          "STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in the server environment",
          "A webhook in Stripe to https://<your site>/api/v1/webhooks/stripe for checkout.session.completed and checkout.session.async_payment_succeeded",
          "A Stripe account approved for healthcare payments",
        ],
      },
      {
        key: "sms",
        name: "Text messaging (Twilio)",
        purpose: "Appointment reminders by text for patients who agreed to texts; STOP and START replies are honored.",
        state: this.sms.isConfigured() ? "CONFIGURED" : "NOT_CONFIGURED",
        environment: this.sms.isConfigured() ? env : null,
        detail: this.sms.isConfigured()
          ? `Sender is set.${this.config.get<string>("TWILIO_WEBHOOK_URL") ? "" : " Set TWILIO_WEBHOOK_URL so STOP replies update patient records."} Send a test text to confirm.`
          : "Not configured, so reminders go by email and in-app only.",
        requirements: [
          "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_MESSAGING_SERVICE_SID (or TWILIO_FROM_NUMBER)",
          "A2P 10DLC brand and campaign registration (or a verified toll-free number)",
          "TWILIO_WEBHOOK_URL = https://<your site>/api/v1/webhooks/twilio/sms, also set as the number's incoming-message webhook",
          "A Business Associate Agreement with Twilio, and each patient's consent to texts",
        ],
      },
    ];
  }

  async sendTestEmail(user: AuthenticatedUser, ipAddress?: string) {
    const recipient = await this.prisma.user.findFirst({ where: { id: user.id, organizationId: user.organizationId }, select: { email: true } });
    await this.mail.send({
      to: recipient!.email,
      subject: "MedSync test email",
      text: "This is a test email from MedSync Billing. Email delivery is working.",
      html: "<p>This is a test email from MedSync Billing. Email delivery is working.</p>",
    });
    await recordAudit(this.prisma, user, "INTEGRATION_TEST_EMAIL_SENT", "Integration", "email", { ipAddress });
    return { sentTo: recipient!.email };
  }

  /** Sends a test text to a number the administrator enters (no patient data). */
  async sendTestSms(user: AuthenticatedUser, phone: string, ipAddress?: string) {
    const number = SmsService.toE164(phone);
    if (!number) throw new BadRequestException("Enter a mobile number, for example (217) 555-0142.");
    await this.sms.send(number, "This is a test text from MedSync. Text messaging is working.");
    await recordAudit(this.prisma, user, "INTEGRATION_TEST_SMS_SENT", "Integration", "sms", { ipAddress });
    return { sentTo: `***-***-${number.slice(-4)}` };
  }

  async systemStatus(user: AuthenticatedUser) {
    const org = user.organizationId;
    const since = new Date(Date.now() - 86_400_000);
    const dbStart = Date.now();
    let database: { status: "ok" | "down"; latencyMs: number | null } = { status: "ok", latencyMs: null };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      database = { status: "ok", latencyMs: Date.now() - dbStart };
    } catch {
      database = { status: "down", latencyMs: null };
    }

    const [users, patients, claims, activeSessions, auditGroups, failedLogins, lockouts, unreadNotifications, integrations] = await Promise.all([
      this.prisma.user.groupBy({ by: ["status"], where: { organizationId: org }, _count: { _all: true } }),
      this.prisma.patient.count({ where: { organizationId: org } }),
      this.prisma.claim.count({ where: { organizationId: org } }),
      this.prisma.session.count({ where: { organizationId: org, revokedAt: null, expiresAt: { gt: new Date() } } }),
      this.prisma.auditEvent.groupBy({ by: ["action"], where: { organizationId: org, createdAt: { gte: since } }, _count: { _all: true }, orderBy: { _count: { action: "desc" } }, take: 12 }),
      this.prisma.auditEvent.count({ where: { organizationId: org, action: "AUTH_LOGIN_FAILED", createdAt: { gte: since } } }),
      this.prisma.auditEvent.count({ where: { organizationId: org, action: "AUTH_LOGIN_LOCKED", createdAt: { gte: since } } }),
      this.prisma.notification.count({ where: { organizationId: org, readAt: null } }),
      this.integrations(user),
    ]);
    const memory = process.memoryUsage();

    return {
      checkedAt: new Date().toISOString(),
      api: {
        status: "ok",
        startedAt: STARTED_AT.toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        environment: this.config.get<string>("NODE_ENV") ?? "development",
        memoryMb: Math.round(memory.rss / 1_048_576),
      },
      database,
      records: {
        users: Object.fromEntries(users.map((row) => [row.status, row._count._all])),
        patients,
        claims,
        activeSessions,
        unreadNotifications,
      },
      security: { failedLogins24h: failedLogins, lockouts24h: lockouts },
      activity24h: auditGroups.map((row) => ({ action: row.action, count: row._count._all })),
      integrations: integrations.map((item) => ({ key: item.key, name: item.name, state: item.state })),
      notes: [
        "Uptime counts from the last API restart.",
        "Server error logs and backups are managed by your hosting environment and aren't visible here.",
      ],
    };
  }
}
