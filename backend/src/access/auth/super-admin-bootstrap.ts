// API › Access › auth · helper · used by: all portals (sign-in)
// What it does: On first start, makes the Super Admin (the owner of MedSync) from the environment settings.
import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AccountType, UserRole, UserStatus } from "@prisma/client";
import { hash } from "bcryptjs";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { ProfilesService } from "./profiles.service";

const ID = "ADM-0001";

/**
 * First run: makes the Super Admin (the owner of MedSync) from SUPERADMIN_EMAIL and
 * SUPERADMIN_PASSWORD (SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD also work). It does nothing once
 * a Super Admin exists, so remove the password from the settings after the first start.
 * Nothing in the website or API can make a Super Admin.
 */
@Injectable()
export class SuperAdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(SuperAdminBootstrap.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
  ) {}

  private setting(name: "EMAIL" | "PASSWORD") {
    return (this.config.get<string>(`SUPERADMIN_${name}`) || this.config.get<string>(`SUPER_ADMIN_${name}`) || "").trim();
  }

  async onApplicationBootstrap() {
    try {
      await this.run();
    } catch (error) {
      this.logger.error(`The Super Admin couldn't be created: ${error instanceof Error ? error.message : error}`);
    }
  }

  /** Returns what happened, for tests. */
  async run(): Promise<"exists" | "not-set" | "created"> {
    const email = this.setting("EMAIL").toLowerCase();
    const password = this.setting("PASSWORD");
    const existing = await this.prisma.user.count({ where: { isSuperAdmin: true, primaryUserId: null } });
    if (existing) {
      if (password) this.logger.warn("The Super Admin already exists. Remove SUPERADMIN_PASSWORD from the API's settings.");
      return "exists";
    }
    if (!email || !password) return "not-set";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("SUPERADMIN_EMAIL isn't a valid email address.");
    if (password.length < 12 || password.length > 128) throw new Error("SUPERADMIN_PASSWORD must have 12 to 128 characters.");
    if (await this.prisma.user.count({ where: { loginEmail: email } })) throw new Error("That email already belongs to another account.");
    const passwordHash = await hash(password, 12);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const platform =
        (await tx.organization.findFirst({ where: { accountType: AccountType.PLATFORM } })) ??
        (await tx.organization.create({ data: { name: "MedSync Platform", slug: "medsync-platform", accountType: AccountType.PLATFORM, allowPatientSelfRegistration: false } }));
      const taken = await tx.user.count({ where: { memberCode: ID } });
      const user = await tx.user.create({
        data: {
          organizationId: platform.id, email, passwordHash, role: UserRole.ADMIN, status: UserStatus.ACTIVE,
          memberCode: taken ? undefined : ID, isSuperAdmin: true, firstName: "Super", lastName: "Admin",
          emailVerifiedAt: now, passwordChangedAt: now,
        },
      });
      await tx.auditEvent.create({ data: { organizationId: platform.id, actorUserId: user.id, action: "SUPER_ADMIN_CREATED", entityType: "User", entityId: user.id, details: { from: "settings" } } });
    });
    const accounts = await this.prisma.organization.findMany({ where: { accountType: { not: AccountType.PLATFORM } }, select: { id: true } });
    for (const account of accounts) await this.profiles.addSuperAdminsTo(this.prisma, account.id);
    this.logger.log("The Super Admin was created from the settings. Remove SUPERADMIN_PASSWORD from them now.");
    return "created";
  }
}
