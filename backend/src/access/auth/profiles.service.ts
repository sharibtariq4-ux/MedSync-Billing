// API › Access › auth · business logic (service) · used by: all portals (sign-in)
// What it does: One person has one sign-in and a separate profile (User row) in each hospital.
import { ForbiddenException, Injectable } from "@nestjs/common";
import { AccountType, OrganizationStatus, Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { entitlementsOf } from "../../platform/common/entitlements";
import { AuthenticatedUser } from "./auth.types";

type Client = Prisma.TransactionClient | PrismaService;

/** Never a valid bcrypt hash, so nobody can sign in with an extra profile's own password. */
const NO_PASSWORD = "!";

/**
 * One person has one sign-in and a separate profile (User row) in each hospital. The main
 * profile holds the password and two-step sign-in; the others point to it. Each profile
 * belongs to exactly one hospital, so records in different hospitals can never be mixed up.
 */
@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The main profile for a sign-in email or an ID such as PAT-1001. */
  async findMain(identifier: string): Promise<User | null> {
    const value = identifier.trim();
    if (value.includes("@")) return this.prisma.user.findUnique({ where: { loginEmail: value.toLowerCase() } });
    const code = value.toUpperCase();
    const user = await this.prisma.user.findUnique({ where: { loginId: code } });
    if (user) return user;
    const alias = await this.prisma.memberIdAlias.findUnique({ where: { code } });
    return alias ? this.prisma.user.findFirst({ where: { id: alias.userId, primaryUserId: null } }) : null;
  }

  /** Every profile of one person, in hospitals that are open. */
  list(accountId: string, client: Client = this.prisma) {
    return client.user.findMany({
      where: { OR: [{ id: accountId }, { primaryUserId: accountId }], organization: { status: OrganizationStatus.ACTIVE } },
      include: { organization: { select: { name: true, accountType: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  /** The profile a sign-in opens: the Super Admin's main one, otherwise the hospital used last. */
  choose<T extends Pick<User, "status" | "primaryUserId" | "isSuperAdmin" | "lastLoginAt">>(profiles: T[]): T | null {
    const active = profiles.filter((profile) => profile.status === UserStatus.ACTIVE);
    const recent = (rows: T[]) => [...rows].sort((a, b) => (b.lastLoginAt?.getTime() ?? 0) - (a.lastLoginAt?.getTime() ?? 0))[0];
    const main = active.find((profile) => profile.isSuperAdmin && !profile.primaryUserId);
    // The Super Admin opens their last-used hospital, with the full menu and the Admin Panel. Their
    // own platform workspace has no patients; it stays one click away under My Hospitals.
    if (main) return recent(active.filter((profile) => profile.primaryUserId)) ?? main;
    return recent(active) ?? null;
  }

  /** Creates the person's profile in another hospital, or updates the one already there. */
  async ensure(
    client: Client,
    accountId: string,
    organizationId: string,
    data: { status: UserStatus; viaAgencyId?: string | null },
  ): Promise<User> {
    const main = await client.user.findFirstOrThrow({ where: { id: accountId, primaryUserId: null } });
    if (main.organizationId === organizationId) return main;
    const shared = {
      email: main.email,
      role: main.role,
      firstName: main.firstName,
      lastName: main.lastName,
      phone: main.phone,
      jobTitle: main.jobTitle,
      avatarKey: main.avatarKey,
      memberCode: main.memberCode,
      emailVerifiedAt: main.emailVerifiedAt,
      fatherName: main.fatherName,
      age: main.age,
      ageRecordedAt: main.ageRecordedAt,
      gender: main.gender,
      address: main.address,
      nationalIdEncrypted: main.nationalIdEncrypted,
      emergencyPhone: main.emergencyPhone,
      enrollment: main.enrollment ?? Prisma.DbNull,
      status: data.status,
      ...(data.viaAgencyId !== undefined ? { viaAgencyId: data.viaAgencyId } : {}),
    };
    return client.user.upsert({
      where: { primaryUserId_organizationId: { primaryUserId: accountId, organizationId } },
      create: {
        ...shared,
        organizationId,
        primaryUserId: accountId,
        passwordHash: NO_PASSWORD,
        preferences: main.preferences as Prisma.InputJsonValue,
      },
      update: { ...shared, rejectedAt: null },
    });
  }

  /** Signs these profiles out everywhere, straight away. */
  async endSessions(userIds: string[], reason: string, client: Client = this.prisma) {
    if (!userIds.length) return;
    await client.session.updateMany({
      where: { userId: { in: userIds }, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  /** Every profile id of one person, including closed ones. */
  async ids(accountId: string, client: Client = this.prisma): Promise<string[]> {
    const rows = await client.user.findMany({
      where: { OR: [{ id: accountId }, { primaryUserId: accountId }] },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * The person's own profile in this hospital, for its audit log. An audit record can only
   * name someone from the same hospital, so this is null if they have no profile there.
   */
  async actorIn(client: Client, user: Pick<AuthenticatedUser, "id" | "accountId" | "organizationId">, organizationId: string) {
    if (user.organizationId === organizationId) return user.id;
    const profile = await client.user.findFirst({
      where: { organizationId, OR: [{ id: user.accountId }, { primaryUserId: user.accountId }] },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  /**
   * Who can add or approve a doctor: the Super Admin anywhere, and a hospital's own administrator
   * in their hospital when its plan includes doctors (Stage 15). The seat limit is enforced by the
   * database. Callers already keep the administrator inside their own hospital.
   */
  async assertCanApproveDoctor(user: Pick<AuthenticatedUser, "isSuperAdmin" | "organizationId">) {
    if (user.isSuperAdmin) return;
    const plan = await entitlementsOf(this.prisma, user.organizationId);
    if (plan && !plan.portals.includes(UserRole.DOCTOR)) {
      throw new ForbiddenException({ code: "PORTAL_NOT_IN_PLAN", message: `Your plan (${plan.planName}) doesn't include doctors. Upgrade your plan to add them.` });
    }
  }

  /** The Super Admin can work in, and chat with people in, every account. */
  async addSuperAdminsTo(client: Client, organizationId: string) {
    const admins = await client.user.findMany({
      where: { isSuperAdmin: true, primaryUserId: null, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    for (const admin of admins) await this.ensure(client, admin.id, organizationId, { status: UserStatus.ACTIVE });
  }

  /**
   * Makes an agency's billers match its connections: a working profile in every connected
   * account for each active biller, and none anywhere else. Access an administrator turned
   * off stays off. Safe to run again at any time.
   */
  async syncAgency(client: Client, agencyId: string) {
    const agency = await client.organization.findUnique({
      where: { id: agencyId },
      select: {
        accountType: true,
        status: true,
        agencyClients: { where: { active: true }, select: { organizationId: true } },
      },
    });
    if (!agency) return;
    const open = agency.accountType === AccountType.BILLING_AGENCY && agency.status === OrganizationStatus.ACTIVE;
    const billers = open
      ? await client.user.findMany({
          where: {
            organizationId: agencyId,
            primaryUserId: null,
            role: UserRole.BILLING_SPECIALIST,
            status: UserStatus.ACTIVE,
          },
          select: { id: true },
        })
      : [];
    const wanted: string[] = [];
    for (const biller of billers) {
      for (const { organizationId } of agency.agencyClients) {
        const existing = await client.user.findUnique({
          where: { primaryUserId_organizationId: { primaryUserId: biller.id, organizationId } },
          select: { accessOffBy: true },
        });
        if (existing?.accessOffBy) continue;
        const profile = await this.ensure(client, biller.id, organizationId, { status: UserStatus.ACTIVE, viaAgencyId: agencyId });
        wanted.push(profile.id);
      }
    }
    const extra = await client.user.findMany({
      where: { viaAgencyId: agencyId, primaryUserId: { not: null }, status: UserStatus.ACTIVE, id: { notIn: wanted } },
      select: { id: true },
    });
    const extraIds = extra.map((row) => row.id);
    if (extraIds.length) await client.user.updateMany({ where: { id: { in: extraIds } }, data: { status: UserStatus.INACTIVE } });
    await this.endSessions(extraIds, "AGENCY_DISCONNECTED", client);
  }
}
