// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: Makes a hospital (or clinic, or single-doctor practice) with its package and its first administrator, who signs in with a temporary password and chooses their own.
import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AccountType, Prisma, UserRole, UserStatus } from "@prisma/client";
import { hash } from "bcryptjs";
import { randomInt } from "node:crypto";
import { ProfilesService } from "../auth/profiles.service";
import { addDaysTo } from "../../platform/common/plan";
import { emailLayout, escapeHtml, MailService } from "../../platform/mail/mail.service";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** A temporary password works this long. After that the Super Admin makes a new one. */
export const TEMP_PASSWORD_HOURS = 72;
/** Packages that get their own first administrator (Single Doctor: the doctor is the administrator). */
export const PROVISIONED_TYPES: AccountType[] = [AccountType.SOLO_DOCTOR, AccountType.SMALL_PRACTICE, AccountType.HOSPITAL];

/** Easy to read aloud and type: no 0/O, 1/l/I. Example: Kp7m-Q2xr-9Hdt */
export function temporaryPassword(): string {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const part = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  return `${part()}-${part()}-${part()}`;
}

/** +92 300 1234567, 0300-1234567 and 923001234567 all become +923001234567. */
export function normalizePhone(value: string | undefined | null): string | null {
  const digits = (value ?? "").replace(/[^0-9]/g, "");
  if (digits.length < 7) return null;
  return digits.startsWith("0") ? `+92${digits.slice(1)}` : `+${digits}`;
}

export type ProvisionInput = {
  type: AccountType;
  hospitalName: string;
  hospitalEmail: string;
  phone?: string;
  /** Pakistan: PKR and Pakistan time. Elsewhere: USD and the time zone given. */
  country: "PK" | "OTHER";
  timezone?: string;
  cycle: "MONTHLY" | "YEARLY";
  price?: number;
  /** The Super Admin's own limits for this account. Empty uses the package's. 0 turns a role off. */
  limits?: { doctors?: number | null; receptionists?: number | null; billers?: number | null; patientsPerMonth?: number | null };
  adminFirstName?: string;
  adminLastName?: string;
  /** Who made it: the Super Admin, or null for a purchase. */
  actorId?: string | null;
  ipAddress?: string;
  /** Called inside the same transaction, e.g. to save the purchase. */
  alsoInside?: (tx: Prisma.TransactionClient, made: { organizationId: string; adminUserId: string }) => Promise<void>;
};

export type Provisioned = {
  organizationId: string;
  hospitalName: string;
  hospitalCode: string;
  hospitalEmail: string;
  adminId: string;
  adminRole: UserRole;
  adminEmail: string;
  /** Shown once, and emailed once to the hospital email. Only its hash is kept. */
  temporaryPassword: string;
  expiresAt: Date;
  loginUrl: string;
};

/**
 * Makes a hospital (or clinic, or single-doctor practice) with its package and its first
 * administrator, who signs in with a temporary password and chooses their own.
 */
@Injectable()
export class ProvisioningService {
  private readonly logger = new Logger(ProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly mail: MailService,
    private readonly notifications: NotificationService,
    private readonly config: ConfigService,
  ) {}

  async provision(input: ProvisionInput): Promise<Provisioned> {
    const plan = await this.prisma.packagePlan.findUniqueOrThrow({ where: { type: input.type } });
    const platform = await this.prisma.organization.findFirst({
      where: { accountType: AccountType.PLATFORM },
      select: { pkrPerUsd: true, pkrRateAt: true, pkrRateSource: true },
    });
    const email = input.hospitalEmail.trim().toLowerCase();
    if (await this.prisma.user.count({ where: { loginEmail: email } })) {
      throw new ConflictException("That email already has a MedSync account. Use another email for the hospital.");
    }
    const password = temporaryPassword();
    const passwordHash = await hash(password, 12);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_HOURS * 3_600_000);
    const phone = normalizePhone(input.phone);
    const pakistan = input.country === "PK";
    const name = input.hospitalName.trim();
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "hospital"}-${now.getTime().toString(36)}`;
    const adminRole = input.type === AccountType.SOLO_DOCTOR ? UserRole.DOCTOR : UserRole.ADMIN;
    const limits = input.limits ?? {};

    let made: { organizationId: string; adminUserId: string; joinCode: string; memberCode: string };
    try {
      made = await this.prisma.$transaction(
        async (tx) => {
          const org = await tx.organization.create({
            data: {
              name,
              slug,
              accountType: input.type,
              hospitalEmail: email,
              phone,
              whatsappNumber: phone,
              timezone: pakistan ? "Asia/Karachi" : input.timezone || "UTC",
              currency: pakistan ? "PKR" : "USD",
              pkrPerUsd: platform?.pkrPerUsd,
              pkrRateAt: platform?.pkrRateAt,
              pkrRateSource: platform?.pkrRateSource,
              subscription: {
                create: {
                  cycle: input.cycle,
                  price: input.price ?? (input.cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice),
                  currency: plan.currency,
                  startsAt: now,
                  expiresAt: addDaysTo(now, input.cycle === "YEARLY" ? 365 : 30),
                  trial: false,
                  maxDoctors: limits.doctors ?? null,
                  maxReceptionists: limits.receptionists ?? null,
                  maxBillers: limits.billers ?? null,
                  maxPatientsPerMonth: limits.patientsPerMonth ?? null,
                },
              },
            },
          });
          await this.profiles.addSuperAdminsTo(tx, org.id);
          const admin = await tx.user.create({
            data: {
              organizationId: org.id,
              email,
              passwordHash,
              role: adminRole,
              status: UserStatus.ACTIVE,
              firstName: input.adminFirstName?.trim() || (adminRole === UserRole.DOCTOR ? "Doctor" : "Hospital"),
              lastName: input.adminLastName?.trim() || (adminRole === UserRole.DOCTOR ? "" : "Admin"),
              phone,
              // The details are emailed to this address, so it is theirs.
              emailVerifiedAt: now,
              mustChangePassword: true,
              tempPasswordExpiresAt: expiresAt,
              passwordChangedAt: now,
            },
          });
          if (adminRole === UserRole.DOCTOR) {
            const doctorName = [admin.firstName, admin.lastName].filter(Boolean).join(" ");
            await tx.provider.create({ data: { organizationId: org.id, userId: admin.id, fullName: `Dr. ${doctorName}`, email, specialty: "General Physician", phone } });
          }
          const fresh = await tx.user.findUniqueOrThrow({ where: { id: admin.id }, select: { memberCode: true } });
          const { joinCode } = await tx.organization.findUniqueOrThrow({ where: { id: org.id }, select: { joinCode: true } });
          const audit = (action: string, entityType: string, entityId: string, details: Prisma.InputJsonObject) =>
            tx.auditEvent.create({ data: { organizationId: org.id, actorUserId: null, action, entityType, entityId, ipAddress: input.ipAddress, details: { ...details, by: input.actorId ?? "purchase" } } });
          await audit("ACCOUNT_CREATED", "Organization", org.id, { type: input.type, limits });
          await audit("ADMIN_CREATED", "User", admin.id, { role: adminRole, memberCode: fresh.memberCode ?? "" });
          await input.alsoInside?.(tx, { organizationId: org.id, adminUserId: admin.id });
          return { organizationId: org.id, adminUserId: admin.id, joinCode: joinCode ?? "", memberCode: fresh.memberCode ?? "" };
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("That hospital email is already used by another hospital. Use a different email.");
      }
      throw error;
    }

    const result: Provisioned = {
      organizationId: made.organizationId,
      hospitalName: name,
      hospitalCode: made.joinCode,
      hospitalEmail: email,
      adminId: made.memberCode,
      adminRole,
      adminEmail: email,
      temporaryPassword: password,
      expiresAt,
      loginUrl: `${this.origin()}/portal/${adminRole === UserRole.DOCTOR ? "doctor" : "admin"}/login`,
    };
    // In the background: a slow mail server never holds up the success screen.
    setImmediate(() => void this.emailWelcome(result).catch((error: unknown) => this.logger.warn(`Welcome email not sent: ${String(error)}`)));
    return result;
  }

  /** A new temporary password, for an administrator whose 72 hours ran out (or who lost it). */
  async newTemporaryPassword(userId: string) {
    const password = temporaryPassword();
    const expiresAt = new Date(Date.now() + TEMP_PASSWORD_HOURS * 3_600_000);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const ids = await this.profiles.ids(userId, tx);
      await tx.user.update({ where: { id: userId }, data: { passwordHash: await hash(password, 12), mustChangePassword: true, tempPasswordExpiresAt: expiresAt, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: now } });
      await tx.session.updateMany({ where: { userId: { in: ids }, revokedAt: null }, data: { revokedAt: now, revokedReason: "PASSWORD_RESET_BY_SUPER_ADMIN" } });
    });
    return { temporaryPassword: password, expiresAt };
  }

  /** Tells every Super Admin, in the app and by email. */
  async tellSuperAdmins(title: string, body: string, link = "/dashboard/admin/panel?tab=purchases") {
    const admins = await this.prisma.user.findMany({ where: { isSuperAdmin: true, primaryUserId: null, status: UserStatus.ACTIVE }, select: { id: true, organizationId: true, loginEmail: true } });
    for (const admin of admins) {
      await this.notifications.notifyUser(admin.organizationId, admin.id, { type: "NEW_ADMIN", title, body, link });
      if (admin.loginEmail && this.mail.isConfigured()) {
        const to = admin.loginEmail;
        setImmediate(() => void this.mail.send({ to, subject: `MedSync: ${title}`, text: body, html: emailLayout(title, `<p>${escapeHtml(body)}</p>`) }).catch(() => undefined));
      }
    }
  }

  private async emailWelcome(made: Provisioned) {
    if (!this.mail.isConfigured()) return;
    const portal = made.adminRole === UserRole.DOCTOR ? "Doctor" : "Admin";
    const rows: Array<[string, string]> = [
      ["Hospital", made.hospitalName],
      ["Hospital code", made.hospitalCode],
      [`Your ${portal} ID`, made.adminId],
      ["Email", made.adminEmail],
      ["Temporary password", made.temporaryPassword],
      ["Sign in here", made.loginUrl],
    ];
    const text = [
      `Welcome to MedSync. Your account for ${made.hospitalName} is ready.`,
      "",
      ...rows.map(([label, value]) => `${label}: ${value}`),
      "",
      `The temporary password works for ${TEMP_PASSWORD_HOURS} hours. When you sign in, you'll choose your own password.`,
    ].join("\n");
    const html = emailLayout(
      `Your MedSync account for ${made.hospitalName}`,
      `<p>Your account is ready. Sign in with these details:</p><table style="border-collapse:collapse">${rows
        .map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#718096">${escapeHtml(label)}</td><td style="padding:4px 0;font-weight:bold">${escapeHtml(value)}</td></tr>`)
        .join("")}</table><p>The temporary password works for ${TEMP_PASSWORD_HOURS} hours. When you sign in, you'll choose your own password.</p>`,
    );
    await this.mail.send({ to: made.hospitalEmail, subject: `Your MedSync account for ${made.hospitalName}`, text, html });
  }

  private origin() {
    return (this.config.get<string>("FRONTEND_ORIGIN") ?? "http://localhost:3000").split(",")[0].trim().replace(/\/$/, "");
  }
}
