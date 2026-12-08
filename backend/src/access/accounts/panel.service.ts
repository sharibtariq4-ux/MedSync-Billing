// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: The Admin Panel. A hospital's administrator works only in their own hospital; the Super Admin works in every account.
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AccountType, OrganizationStatus, PackagePlan, Prisma, User, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { ChatService, describePerson, roomInclude } from "../../practice-operations/chat/chat.service";
import { canTalk, pairKey, ROLE_CHATS, visitLock } from "../../practice-operations/chat/chat-rules";
import { PAGE_SIZE } from "../../platform/common/paging";
import { requirePhone } from "../../platform/common/phone";
import { zonedParts, zonedTimeToUtc } from "../../platform/common/zoned-time";
import { isValidTimeZone } from "../me/preferences";
import { ACCOUNT_TRIAL_DAYS, addDaysTo, presentPatientPlan } from "../../platform/common/plan";
import { entitlementsFrom, seatLimit } from "../../platform/common/entitlements";
import { PrismaService } from "../../platform/prisma/prisma.service";
import {
  ChangePackageDto,
  ChatPermissionDto,
  CreateAccountDto,
  CreateIdDto,
  DepartmentDto,
  EditPersonDto,
  PanelQueryDto,
  PeopleQueryDto,
  SetAccessDto,
  UpdateAccountDto,
  UpdatePlanDto,
} from "./dto/accounts.dto";
import { EnrollmentService } from "./enrollment.service";

type Tx = Prisma.TransactionClient;
type Usage = { doctors: number; receptionists: number; billers: number; patientsThisMonth: number; connections: number };

const PLATFORM = AccountType.PLATFORM;
/** Accounts with their own administrator. A solo doctor is their own; agencies are run by the Super Admin. */
const ADMIN_ACCOUNTS: AccountType[] = [AccountType.HOSPITAL, AccountType.SMALL_PRACTICE];
const personSelect = {
  id: true, firstName: true, lastName: true, email: true, role: true, memberCode: true, status: true, chatEnabled: true,
  providerProfile: { select: { fullName: true } },
} satisfies Prisma.UserSelect;

const nameOf = (person: { firstName: string | null; lastName: string | null }) =>
  [person.firstName, person.lastName].filter(Boolean).join(" ");
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/**
 * The Admin Panel. A hospital's administrator works only in their own hospital; the Super
 * Admin works in every account. Every method checks this before it reads or changes anything.
 */
@Injectable()
export class PanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly enrollment: EnrollmentService,
    private readonly chats: ChatService,
  ) {}

  /* ---------- Who can see what ---------- */

  /** Limits a query to the account the administrator may see. */
  private scope(user: AuthenticatedUser, requested?: string): { organizationId?: string } {
    if (user.isSuperAdmin) return requested ? { organizationId: requested } : {};
    if (requested && requested !== user.organizationId) throw new NotFoundException("That hospital wasn't found.");
    return { organizationId: user.organizationId };
  }

  private assertIn(user: AuthenticatedUser, organizationId: string) {
    if (!user.isSuperAdmin && organizationId !== user.organizationId) throw new NotFoundException("That hospital wasn't found.");
  }

  private assertSuperAdmin(user: AuthenticatedUser) {
    if (!user.isSuperAdmin) throw new ForbiddenException("Only the Super Admin can do this.");
  }

  /** The profile an administrator wants to change, after checking they're allowed to. */
  private async target(id: string, user: AuthenticatedUser) {
    const person = await this.prisma.user.findFirst({
      where: { id, ...this.scope(user) },
      include: { primaryUser: { select: { isSuperAdmin: true } }, _count: { select: { hospitalProfiles: true } } },
    });
    if (!person) throw new NotFoundException("That person wasn't found.");
    if (person.isSuperAdmin || person.primaryUser?.isSuperAdmin) {
      throw new ForbiddenException("The Super Admin's access can't be changed here.");
    }
    if (person.role === UserRole.ADMIN && !user.isSuperAdmin) {
      throw new ForbiddenException("Only the Super Admin can change an administrator.");
    }
    return person;
  }

  /** Hospitals for the panel's filter and forms. */
  async hospitals(user: AuthenticatedUser) {
    const rows = await this.prisma.organization.findMany({
      where: { accountType: { not: PLATFORM }, deletedAt: null, ...(user.isSuperAdmin ? {} : { id: user.organizationId }) },
      select: {
        id: true, name: true, accountType: true, joinCode: true, hospitalEmail: true, status: true,
        departments: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      },
      orderBy: { name: "asc" },
    });
    return { isSuperAdmin: user.isSuperAdmin, hospitals: rows };
  }

  /* ---------- Tabs 1 to 4: people ---------- */

  async people(query: PeopleQueryDto, user: AuthenticatedUser) {
    const scope = this.scope(user, query.organizationId);
    const term = query.q?.trim();
    const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
    const names = term ? [{ firstName: contains(term) }, { lastName: contains(term) }, { memberCode: contains(term) }, { phone: contains(term) }] : [];
    const rows = query.role === UserRole.PATIENT
      ? await this.patientRows(query, scope, names)
      : await this.staffRows(query, scope, term ? [...names, { email: contains(term) }] : []);
    if (query.after) return { rows, requests: [], openIds: [] };

    const [requests, openIds] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          ...scope,
          role: query.role,
          deletedAt: null,
          OR: query.status === "PENDING" ? [{ status: UserStatus.PENDING_APPROVAL }]
            : query.status === "REJECTED" ? [{ rejectedAt: { not: null }, status: UserStatus.INACTIVE }]
              : query.status ? [{ id: "none" }]
                : [{ status: UserStatus.PENDING_APPROVAL }, { rejectedAt: { gt: new Date(Date.now() - 90 * 86_400_000) } }],
          ...(term ? { AND: { OR: [...names, { requestedCode: contains(term) }] } } : {}),
        },
        include: { organization: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      }),
      // Patients' IDs are on their charts, so this finds none for them.
      this.prisma.memberId.findMany({
            where: {
              ...scope,
              role: query.role,
              status: "AVAILABLE",
              // Expired IDs stay listed for 30 days, so the administrator sees why a sign-up failed.
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(Date.now() - 30 * 86_400_000) } }],
              ...(term ? { OR: [{ code: contains(term) }, { firstName: contains(term) }, { lastName: contains(term) }] } : {}),
            },
            include: { organization: { select: { id: true, name: true } } },
            orderBy: { createdAt: "desc" },
          }),
    ]);
    return {
      rows,
      requests: requests.map((row) => {
        const details = (row.enrollment ?? {}) as Record<string, unknown>;
        return {
          id: row.id,
          memberCode: row.requestedCode ?? row.memberCode,
          name: nameOf(row),
          fatherName: row.fatherName,
          phone: row.phone,
          email: row.rejectedAt && !row.primaryUserId ? null : row.email,
          hospital: row.organization,
          enrollment: row.status === UserStatus.PENDING_APPROVAL ? (row.changesNote ? "CHANGES_REQUESTED" : "PENDING") : "REJECTED",
          rejectionReason: row.rejectionReason,
          changesNote: row.changesNote,
          joiningAnotherHospital: Boolean(row.primaryUserId),
          specialty: (details.specialty as string | undefined) ?? null,
          experienceYears: (details.experienceYears as number | undefined) ?? null,
          qualification: (details.qualification as string | undefined) ?? null,
          licenseNumber: (details.licenseNumber as string | undefined) ?? null,
          createdAt: row.createdAt,
        };
      }),
      // An ID with a waiting request is shown once, with that request.
      openIds: openIds.filter((row) => !requests.some((request) => request.status === UserStatus.PENDING_APPROVAL && request.requestedCode === row.code)).map((row) => ({
        code: row.code, name: nameOf(row), email: row.email, phone: row.phone, hospital: row.organization, createdAt: row.createdAt,
        note: row.note, expiresAt: row.expiresAt, expired: Boolean(row.expiresAt && row.expiresAt <= new Date()),
      })),
    };
  }

  private async patientRows(query: PeopleQueryDto, scope: { organizationId?: string }, names: Prisma.PatientWhereInput[]) {
    if (query.status === "PENDING" || query.status === "REJECTED") return [];
    const access: Prisma.PatientWhereInput = query.status === "ACTIVE" ? { user: { status: UserStatus.ACTIVE, deletedAt: null } }
      : query.status === "SUSPENDED" ? { user: { status: UserStatus.INACTIVE, rejectedAt: null, deletedAt: null } } : {};
    const rows = await this.prisma.patient.findMany({
      where: { ...scope, ...access, mergedIntoId: null, NOT: { id: query.after }, ...(names.length ? { OR: [...names, { fatherName: names[0].firstName as Prisma.StringNullableFilter }] } : {}) },
      include: {
        organization: { select: { id: true, name: true } },
        user: { include: { primaryUser: { select: { planUntil: true, planTrial: true } } } },
        appointments: {
          where: { status: { notIn: ["CANCELLED", "NO_SHOW"] } },
          orderBy: { startsAt: "desc" },
          take: 1,
          select: { provider: { select: { fullName: true } } },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after } } : {}),
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.user && !row.user.deletedAt ? row.user.id : null,
      locked: Boolean(row.user?.lockedUntil && row.user.lockedUntil > new Date()),
      memberCode: row.memberCode,
      name: nameOf(row),
      firstName: row.firstName,
      lastName: row.lastName,
      fatherName: row.fatherName,
      phone: row.phone,
      email: row.email,
      hospital: row.organization,
      hospitals: [row.organization],
      doctor: row.appointments[0]?.provider.fullName ?? null,
      plan: presentPatientPlan(row.user?.primaryUser ?? row.user),
      ...this.access(row.user),
    }));
  }

  private async staffRows(query: PeopleQueryDto, scope: { organizationId?: string }, names: Prisma.UserWhereInput[]) {
    if (query.status === "PENDING" || query.status === "REJECTED") return [];
    const rows = await this.prisma.user.findMany({
      where: {
        ...scope,
        role: query.role,
        status: query.status === "ACTIVE" ? UserStatus.ACTIVE : query.status === "SUSPENDED" ? UserStatus.INACTIVE : { not: UserStatus.PENDING_APPROVAL },
        rejectedAt: null,
        deletedAt: null,
        ...(query.shift ? { shift: query.shift } : {}),
        ...(query.specialty?.trim() ? { providerProfile: { specialty: { contains: query.specialty.trim(), mode: "insensitive" } } } : {}),
        NOT: { id: query.after },
        isSuperAdmin: false,
        AND: [
          // The Super Admin's own profiles in each hospital aren't managed here.
          { OR: [{ primaryUserId: null }, { primaryUser: { isSuperAdmin: false } }] },
          ...(names.length ? [{ OR: names }] : []),
        ],
      },
      include: {
        organization: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        providerProfile: { select: { fullName: true, specialty: true, experienceYears: true, consultationFee: true, weeklySchedule: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after } } : {}),
    });
    // Only the Super Admin sees the other hospitals where someone works.
    const accountIds = [...new Set(rows.map((row) => row.primaryUserId ?? row.id))];
    const others = scope.organizationId && rows.length === 0
      ? []
      : await this.prisma.user.findMany({
          where: {
            OR: [{ id: { in: accountIds } }, { primaryUserId: { in: accountIds } }],
            status: UserStatus.ACTIVE,
            ...scope,
          },
          select: { id: true, primaryUserId: true, organization: { select: { id: true, name: true } } },
        });
    return rows.map((row) => {
      const accountId = row.primaryUserId ?? row.id;
      return {
        id: row.id,
        userId: row.id,
        memberCode: row.memberCode,
        name: row.providerProfile?.fullName ?? nameOf(row),
        firstName: row.firstName,
        lastName: row.lastName,
        fatherName: row.fatherName,
        phone: row.phone,
        email: row.email,
        hospital: row.organization,
        hospitals: others.filter((other) => (other.primaryUserId ?? other.id) === accountId).map((other) => other.organization),
        isMainProfile: !row.primaryUserId,
        shift: row.shift,
        department: row.department,
        specialty: row.providerProfile?.specialty ?? null,
        experienceYears: row.providerProfile?.experienceYears ?? null,
        consultationFee: row.providerProfile?.consultationFee?.toFixed(2) ?? null,
        weeklySchedule: row.providerProfile?.weeklySchedule ?? null,
        locked: Boolean(row.lockedUntil && row.lockedUntil > new Date()),
        viaAgency: Boolean(row.viaAgencyId),
        doctor: null,
        ...this.access(row),
      };
    });
  }

  private access(user: (Pick<User, "status" | "blockedAt" | "accessOffBy" | "chatEnabled" | "lastLoginAt"> & { deletedAt?: Date | null }) | null) {
    if (!user || user.deletedAt) return { access: "NO_ACCOUNT" as const, offByPlatform: false, chatEnabled: false, lastLoginAt: null };
    return {
      access: user.status === UserStatus.ACTIVE
        ? ("ON" as const)
        : user.status === UserStatus.PENDING_APPROVAL ? ("PENDING" as const) : user.blockedAt ? ("BLOCKED" as const) : ("OFF" as const),
      offByPlatform: user.accessOffBy === "PLATFORM",
      chatEnabled: user.chatEnabled,
      lastLoginAt: user.lastLoginAt,
    };
  }

  async approve(id: string, user: AuthenticatedUser, ipAddress?: string) {
    await this.target(id, user);
    return this.enrollment.approve(id, user, ipAddress);
  }

  async reject(id: string, reason: string, user: AuthenticatedUser, ipAddress?: string) {
    await this.target(id, user);
    return this.enrollment.reject(id, user, ipAddress, reason);
  }

  async setAccess(id: string, dto: SetAccessDto, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.target(id, user);
    if (person.id === user.id) throw new BadRequestException("You can't change your own access.");
    if (dto.everywhere) this.assertSuperAdmin(user);
    const accountId = person.primaryUserId ?? person.id;
    const everyone = dto.everywhere
      ? await this.prisma.user.findMany({ where: { OR: [{ id: accountId }, { primaryUserId: accountId }] } })
      : [person];
    // Waiting and rejected requests aren't switched on here. They need an answer in the request list.
    const people = everyone.filter((row) => row.status !== UserStatus.PENDING_APPROVAL && !row.rejectedAt);
    if (!people.length) throw new BadRequestException("Approve this request first.");
    if (!user.isSuperAdmin && person.accessOffBy === "PLATFORM") {
      throw new ForbiddenException("The Super Admin turned this access off, so only they can turn it back on.");
    }

    const on = dto.access === "ON";
    await this.prisma.$transaction(
      async (tx) => {
        for (const row of people) {
          if (on && row.viaAgencyId) {
            // An agency's biller works here only while their agency is connected; the sync decides.
            await tx.user.update({ where: { id: row.id }, data: { blockedAt: null, accessOffBy: null } });
            continue;
          }
          await tx.user.update({
            where: { id: row.id },
            data: on
              ? { status: UserStatus.ACTIVE, blockedAt: null, accessOffBy: null, lockedUntil: null, failedLoginCount: 0 }
              : {
                  status: UserStatus.INACTIVE,
                  blockedAt: dto.access === "BLOCKED" ? new Date() : null,
                  accessOffBy: user.isSuperAdmin ? "PLATFORM" : "HOSPITAL",
                },
          });
        }
        const ids = people.map((row) => row.id);
        if (!on) await this.profiles.endSessions(ids, dto.access === "BLOCKED" ? "ACCOUNT_BLOCKED" : "ACCOUNT_DEACTIVATED", tx);
        for (const agencyId of new Set(people.flatMap((row) => [row.viaAgencyId ?? [], row.role === UserRole.BILLING_SPECIALIST ? row.organizationId : []].flat()))) {
          await this.profiles.syncAgency(tx, agencyId);
        }
        await this.audit(tx, user, person.organizationId, "PERSON_ACCESS_CHANGED", "User", id, { access: dto.access, everywhere: Boolean(dto.everywhere) }, ipAddress);
      },
      { timeout: 20_000 },
    );
    const title = on ? "Your access was turned on" : dto.access === "BLOCKED" ? "Your account was blocked" : "Your access was turned off";
    for (const row of people) {
      await this.enrollment.tellPerson(row, title, on ? "You can sign in again." : "Contact the hospital if you have questions.");
    }
    const updated = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (on && updated.status !== UserStatus.ACTIVE) {
      throw new BadRequestException("The block was removed, but this biller's agency isn't connected, or their agency account is off.");
    }
    return this.access(updated);
  }

  async setPersonChat(id: string, enabled: boolean, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.target(id, user);
    await this.prisma.user.update({ where: { id }, data: { chatEnabled: enabled } });
    await this.audit(this.prisma, user, person.organizationId, "PERSON_CHAT_CHANGED", "User", id, { enabled }, ipAddress);
    await this.enrollment.tellPerson(person, enabled ? "Chat was turned on" : "Chat was turned off", enabled ? "You can send chat messages again." : "You can still read your earlier chats.");
    return { chatEnabled: enabled };
  }

  /** Adds months to a patient's plan, after today or after the date it already ends. The same in every hospital. */
  async extendPatientPlan(id: string, months: number, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    const person = await this.target(id, user);
    if (person.role !== UserRole.PATIENT) throw new BadRequestException("Only patients have their own plan. Renew the account's package instead.");
    const mainId = person.primaryUserId ?? person.id;
    const planUntil = await this.prisma.$transaction(async (tx) => {
      // Locked, so clicking twice quickly adds both terms instead of losing one.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${mainId} FOR UPDATE`;
      const main = await tx.user.findUniqueOrThrow({ where: { id: mainId }, select: { planUntil: true } });
      const now = new Date();
      const from = main.planUntil && main.planUntil > now ? main.planUntil : now;
      let until = from;
      for (let month = 0; month < months; month += 1) until = this.addCycle(until, "MONTHLY");
      await tx.user.update({ where: { id: mainId }, data: { planUntil: until, planTrial: false } });
      await this.audit(tx, user, person.organizationId, "PATIENT_PLAN_EXTENDED", "User", id, { months }, ipAddress);
      return until;
    });
    await this.enrollment.tellPerson(person, "Your MedSync plan was extended", "You can keep using the AI assistant.");
    return { planUntil };
  }

  async editPerson(id: string, dto: EditPersonDto, user: AuthenticatedUser, ipAddress?: string) {
    const person = await this.target(id, user);
    if (person.role === UserRole.PATIENT) throw new BadRequestException("Edit a patient from their patient record.");
    if (dto.departmentId) {
      const known = await this.prisma.department.count({ where: { id: dto.departmentId, organizationId: person.organizationId } });
      if (!known) throw new BadRequestException("That department isn't in this hospital.");
    }
    const personal = {
      firstName: dto.firstName?.trim(),
      lastName: dto.lastName?.trim(),
      fatherName: dto.fatherName === undefined ? undefined : dto.fatherName.trim() || null,
      phone: dto.phone === undefined ? undefined : dto.phone.trim() ? requirePhone(dto.phone) : null,
    };
    const changesPersonal = Object.entries(personal).some(([key, value]) => value !== undefined && value !== person[key as keyof typeof personal]);
    // These details are the same everywhere, so one hospital can't change them for the others.
    if (changesPersonal && !user.isSuperAdmin && (person.primaryUserId || person._count.hospitalProfiles)) {
      throw new ForbiddenException("This person uses more than one hospital, so only the Super Admin can change their name, father's name or phone.");
    }
    const department = dto.departmentId === undefined ? undefined : dto.departmentId || null;
    await this.prisma.$transaction(async (tx) => {
      if (changesPersonal) {
        await tx.user.updateMany({ where: { id: { in: await this.profiles.ids(person.primaryUserId ?? person.id, tx) } }, data: personal });
      }
      await tx.user.update({
        where: { id },
        data: { shift: dto.shift === undefined ? undefined : dto.shift || null, departmentId: department },
      });
      if (person.role === UserRole.DOCTOR) {
        if (dto.timings && dto.timings.start >= dto.timings.end) throw new BadRequestException("The end time must be after the start time.");
        await tx.provider.updateMany({
          where: { userId: id },
          data: {
            specialty: dto.specialty?.trim(),
            experienceYears: dto.experienceYears,
            consultationFee: dto.consultationFee,
            departmentId: department,
            ...(dto.timings
              ? { weeklySchedule: Object.fromEntries(DAYS.filter((day) => dto.timings!.days.includes(day)).map((day) => [day, [{ start: dto.timings!.start, end: dto.timings!.end }]])) }
              : {}),
          },
        });
      }
      await this.audit(tx, user, person.organizationId, "PERSON_EDITED", "User", id, { fields: Object.keys(dto) }, ipAddress);
    });
    return { saved: true };
  }

  /* ---------- IDs ---------- */

  async createId(dto: CreateIdDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertIn(user, dto.organizationId);
    if (dto.role === UserRole.ADMIN) this.assertSuperAdmin(user);
    if (dto.role === UserRole.DOCTOR) await this.profiles.assertCanApproveDoctor(user);
    const phone = dto.phone?.trim() ? requirePhone(dto.phone) : null;
    return this.prisma.$transaction(async (tx) => {
      const account = await this.lock(tx, dto.organizationId);
      if (account.accountType === PLATFORM) throw new BadRequestException("Choose a hospital, doctor or agency account.");
      if (dto.role === UserRole.ADMIN && !ADMIN_ACCOUNTS.includes(account.accountType)) {
        throw new BadRequestException("Only Hospital and Small Practice accounts have their own administrator. A solo doctor is their own administrator, and the Super Admin manages agencies.");
      }
      const plan = await tx.packagePlan.findUniqueOrThrow({ where: { type: account.accountType } });
      // The account's own limits (set by the Super Admin) come before the package's.
      const own = await tx.subscription.findUnique({ where: { organizationId: dto.organizationId } });
      const allowed = dto.role === UserRole.ADMIN ? 1 : (seatLimit(entitlementsFrom(plan, own), dto.role) ?? null);
      if (allowed !== null && (await this.placesTaken(tx, dto.organizationId, dto.role)) >= allowed) {
        throw new ForbiddenException({
          code: "PACKAGE_LIMIT",
          message: dto.role === UserRole.ADMIN
            ? "This account already has an administrator, or an Admin ID waiting to be used. Each account has one."
            : "Upgrade Package to Add More Staff.",
        });
      }
      const [{ code }] = await tx.$queryRaw<Array<{ code: string }>>`SELECT medsync_next_id(${dto.role}::text) AS code`;
      const days = dto.expiresInDays ?? account.idExpiryDays;
      const created = await tx.memberId.create({
        data: {
          code,
          organizationId: dto.organizationId,
          role: dto.role,
          firstName: dto.firstName?.trim() || null,
          lastName: dto.lastName?.trim() || null,
          email: dto.email?.trim().toLowerCase() || null,
          phone,
          note: dto.note?.trim() || null,
          expiresAt: new Date(Date.now() + days * 86_400_000),
          createdById: user.id,
        },
      });
      await this.audit(tx, user, dto.organizationId, "MEMBER_ID_CREATED", "MemberId", code, { role: dto.role, expiresInDays: days }, ipAddress);
      return { code: created.code, expiresAt: created.expiresAt, hospital: { name: account.name, joinCode: account.joinCode, hospitalEmail: account.hospitalEmail } };
    });
  }

  async deleteId(code: string, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.prisma.memberId.findFirst({ where: { code, ...this.scope(user) } });
    if (!row) throw new NotFoundException("That ID wasn't found.");
    if (row.role === UserRole.ADMIN) this.assertSuperAdmin(user);
    // The row stays, so a revoked ID is never given to someone else.
    const deleted = await this.prisma.memberId.updateMany({ where: { code, status: "AVAILABLE" }, data: { status: "DELETED" } });
    if (deleted.count !== 1) throw new ConflictException("This ID was already used for a sign-up, so it can't be revoked. Reject the sign-up or suspend the person instead.");
    await this.audit(this.prisma, user, row.organizationId, "MEMBER_ID_REVOKED", "MemberId", code, {}, ipAddress);
    return { deleted: true };
  }

  /* ---------- Doctors in several hospitals ---------- */

  async addDoctorHospital(id: string, organizationId: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    const doctor = await this.target(id, user);
    if (doctor.role !== UserRole.DOCTOR) throw new BadRequestException("Only doctors can be added to more hospitals.");
    const accountId = doctor.primaryUserId ?? doctor.id;
    const hospital = await this.prisma.organization.findFirst({
      where: { id: organizationId, status: OrganizationStatus.ACTIVE, deletedAt: null, accountType: { in: [AccountType.HOSPITAL, AccountType.SMALL_PRACTICE, AccountType.SOLO_DOCTOR] } },
      select: { name: true },
    });
    if (!hospital) throw new NotFoundException("That hospital wasn't found.");
    const main = await this.prisma.user.findUniqueOrThrow({ where: { id: accountId } });
    if (main.status === UserStatus.PENDING_APPROVAL || main.rejectedAt) throw new BadRequestException("Approve this doctor's sign-up first.");
    const existing = await this.prisma.user.findFirst({ where: { organizationId, OR: [{ id: accountId }, { primaryUserId: accountId }] } });
    if (existing?.status === UserStatus.ACTIVE) throw new ConflictException(`This doctor already works at ${hospital.name}.`);
    if (existing && !existing.primaryUserId) throw new BadRequestException("This is the doctor's main hospital. Turn their access on there instead.");

    await this.prisma.$transaction(async (tx) => {
      const profile = await this.profiles.ensure(tx, accountId, organizationId, { status: UserStatus.PENDING_APPROVAL });
      await this.audit(tx, user, organizationId, "DOCTOR_ADDED_TO_HOSPITAL", "User", profile.id, {}, ipAddress);
    });
    const profile = await this.prisma.user.findUniqueOrThrow({
      where: { primaryUserId_organizationId: { primaryUserId: accountId, organizationId } },
    });
    await this.prisma.user.update({ where: { id: profile.id }, data: { blockedAt: null, accessOffBy: null } });
    return this.enrollment.approve(profile.id, user, ipAddress);
  }

  async removeDoctorHospital(id: string, organizationId: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    const doctor = await this.target(id, user);
    const accountId = doctor.primaryUserId ?? doctor.id;
    const profile = await this.prisma.user.findFirst({ where: { organizationId, role: UserRole.DOCTOR, OR: [{ id: accountId }, { primaryUserId: accountId }] } });
    if (!profile) throw new NotFoundException("This doctor doesn't work at that hospital.");
    const upcoming = await this.prisma.appointment.count({
      where: { provider: { userId: profile.id }, startsAt: { gt: new Date() }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    });
    if (upcoming) {
      throw new BadRequestException(`This doctor has ${upcoming} upcoming appointment${upcoming === 1 ? "" : "s"} there. Move or cancel ${upcoming === 1 ? "it" : "them"} first.`);
    }
    return this.setAccess(profile.id, { access: "OFF" }, user, ipAddress);
  }

  /* ---------- Tab 5: appointments ---------- */

  async appointments(query: PanelQueryDto, user: AuthenticatedUser) {
    const term = query.q?.trim();
    const contains = { contains: term, mode: "insensitive" as const };
    const rows = await this.prisma.appointment.findMany({
      where: {
        ...this.scope(user, query.organizationId),
        NOT: { id: query.after },
        ...(term
          ? {
              OR: [
                { code: contains },
                { provider: { OR: [{ fullName: contains }, { user: { memberCode: contains } }] } },
                { patient: { OR: [{ firstName: contains }, { lastName: contains }, { memberCode: contains }] } },
                { organization: { name: contains } },
              ],
            }
          : {}),
      },
      include: {
        organization: { select: { id: true, name: true, timezone: true } },
        patient: { select: { firstName: true, lastName: true, memberCode: true } },
        provider: { select: { fullName: true, user: { select: { memberCode: true } } } },
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after } } : {}),
    });
    const saleIds = rows.flatMap((row) => row.consultationSaleId ?? []);
    const sales = new Map(
      (await this.prisma.sale.findMany({ where: { id: { in: saleIds } }, select: { id: true, status: true, total: true } })).map((sale) => [sale.id, sale]),
    );
    return rows.map((row) => {
      const sale = row.consultationSaleId ? sales.get(row.consultationSaleId) : undefined;
      const feeStatus = row.consultationSaleId ? (sale?.status ?? "MISSING") : null;
      return {
        id: row.id,
        code: row.code,
        startsAt: row.startsAt,
        timeZone: row.organization.timezone,
        status: row.status,
        hospital: { id: row.organization.id, name: row.organization.name },
        doctor: { name: row.provider.fullName, memberCode: row.provider.user?.memberCode ?? null },
        patient: { name: nameOf(row.patient), memberCode: row.patient.memberCode },
        fee: sale ? { total: sale.total.toFixed(2), status: sale.status } : null,
        chatLockedReason: visitLock({ ...row, feeStatus }),
      };
    });
  }

  /* ---------- Tab 6: access control ---------- */

  /** Who may chat with whom by role, and the pairs turned off in one hospital. */
  async chatPermissions(organizationId: string, user: AuthenticatedUser) {
    this.assertIn(user, organizationId);
    const [hospital, blocks] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } }),
      this.prisma.chatBlock.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } }),
    ]);
    const ids = [...new Set(blocks.flatMap((block) => block.pairKey.split(":")))];
    const people = new Map(
      (await this.prisma.user.findMany({ where: { organizationId, id: { in: ids } }, select: personSelect })).map((person) => [person.id, describePerson(person, hospital.name)]),
    );
    return {
      rules: ROLE_CHATS,
      off: blocks.flatMap((block) => {
        const [a, b] = block.pairKey.split(":").map((id) => people.get(id));
        return a && b ? [{ a, b, since: block.createdAt }] : [];
      }),
    };
  }

  async findPeople(organizationId: string, q: string | undefined, user: AuthenticatedUser) {
    this.assertIn(user, organizationId);
    const term = q?.trim();
    const contains = { contains: term, mode: "insensitive" as const };
    const hospital = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
    const people = await this.prisma.user.findMany({
      where: {
        organizationId,
        status: UserStatus.ACTIVE,
        ...(term ? { OR: [{ firstName: contains }, { lastName: contains }, { memberCode: contains }] } : {}),
      },
      select: personSelect,
      orderBy: [{ role: "asc" }, { lastName: "asc" }, { id: "asc" }],
      take: 30,
    });
    return people.map((person) => describePerson(person, hospital.name));
  }

  async setChatPermission(dto: ChatPermissionDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertIn(user, dto.organizationId);
    if (dto.userAId === dto.userBId) throw new BadRequestException("Choose two different people.");
    const people = await this.prisma.user.findMany({
      where: { organizationId: dto.organizationId, id: { in: [dto.userAId, dto.userBId] } },
      include: { primaryUser: { select: { isSuperAdmin: true } } },
    });
    if (people.length !== 2) throw new NotFoundException("Both people must be in this hospital.");
    if (!user.isSuperAdmin && people.some((person) => person.isSuperAdmin || person.primaryUser?.isSuperAdmin)) {
      throw new ForbiddenException("Chats with the Super Admin can't be changed here.");
    }
    const [a, b] = people;
    const doctorAndPatient = [a, b].some((p) => p.role === UserRole.DOCTOR) && [a, b].some((p) => p.role === UserRole.PATIENT);
    if (!canTalk(a.role, b.role) && !doctorAndPatient) throw new BadRequestException("These two roles never chat with each other.");
    const key = pairKey(a.id, b.id);
    await this.prisma.$transaction(async (tx) => {
      if (dto.enabled) await tx.chatBlock.deleteMany({ where: { organizationId: dto.organizationId, pairKey: key } });
      else {
        await tx.chatBlock.upsert({
          where: { organizationId_pairKey: { organizationId: dto.organizationId, pairKey: key } },
          create: { organizationId: dto.organizationId, pairKey: key, createdById: user.id },
          update: {},
        });
      }
      await this.audit(tx, user, dto.organizationId, "CHAT_PERMISSION_CHANGED", "ChatBlock", key, { enabled: dto.enabled }, ipAddress);
    });
    for (const [person, other] of [[a, b], [b, a]]) {
      await this.enrollment.tellPerson(person, dto.enabled ? "A chat was turned on" : "A chat was turned off", `Chat with ${nameOf(other)} (${other.memberCode ?? "no ID"}) is ${dto.enabled ? "on" : "off"}.`);
    }
    return this.chatPermissions(dto.organizationId, user);
  }

  /* ---------- Tab 7: chats (never the messages themselves) ---------- */

  async chatRooms(query: PanelQueryDto, user: AuthenticatedUser) {
    const term = query.q?.trim();
    const contains = { contains: term, mode: "insensitive" as const };
    const person = { OR: [{ firstName: contains }, { lastName: contains }, { memberCode: contains }] };
    const rooms = await this.prisma.chatRoom.findMany({
      where: {
        ...this.scope(user, query.organizationId),
        NOT: { id: query.after },
        ...(term
          ? {
              OR: [
                { conversationId: contains },
                { organization: { name: contains } },
                { appointmentId: null, members: { some: { user: person } } },
                { appointment: { OR: [{ code: contains }, { patient: { user: person } }, { provider: { OR: [{ fullName: contains }, { user: person }] } }] } },
              ],
            }
          : {}),
      },
      include: { ...roomInclude, _count: { select: { messages: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after } } : {}),
    });
    const locks = await this.chats.locks(rooms);
    return rooms.map((room) => ({
      id: room.id,
      linkId: room.appointment?.code ?? room.conversationId,
      kind: room.appointment ? "APPOINTMENT" : "CONVERSATION",
      hospital: { id: room.organizationId, name: room.organization.name },
      people: this.chats.people(room).map((member) => describePerson(member, room.organization.name).label),
      enabled: room.enabled,
      lockedReason: locks.get(room.id) ?? null,
      messageCount: room._count.messages,
      lastMessageAt: room.lastMessageAt,
    }));
  }

  async setRoom(id: string, enabled: boolean, user: AuthenticatedUser, ipAddress?: string) {
    const room = await this.prisma.chatRoom.findFirst({ where: { id, ...this.scope(user) }, include: roomInclude });
    if (!room) throw new NotFoundException("Chat not found.");
    await this.prisma.chatRoom.update({ where: { id }, data: { enabled } });
    await this.audit(this.prisma, user, room.organizationId, "CHAT_ROOM_CHANGED", "ChatRoom", id, { enabled }, ipAddress);
    for (const person of this.chats.people(room)) {
      await this.enrollment.tellPerson({ ...person, organizationId: room.organizationId }, enabled ? "A chat was turned on" : "A chat was turned off", `Chat ${room.appointment?.code ?? room.conversationId} is ${enabled ? "on" : "off"}.`);
    }
    return { enabled };
  }

  /* ---------- Tab 8: packages ---------- */

  async plans() {
    const rows = await this.prisma.packagePlan.findMany({ orderBy: { monthlyPrice: "asc" } });
    return rows.map((row) => this.presentPlan(row));
  }

  async updatePlan(type: AccountType, dto: UpdatePlanDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    const row = await this.prisma.packagePlan.update({ where: { type }, data: { ...dto, name: dto.name.trim() } });
    await this.audit(this.prisma, user, user.organizationId, "PACKAGE_PLAN_CHANGED", "PackagePlan", type, {}, ipAddress);
    return this.presentPlan(row);
  }

  async accounts(query: PanelQueryDto, user: AuthenticatedUser) {
    const term = query.q?.trim();
    const contains = { contains: term, mode: "insensitive" as const };
    const scope = this.scope(user, query.organizationId);
    const rows = await this.prisma.organization.findMany({
      where: {
        accountType: { not: PLATFORM },
        deletedAt: null,
        ...(scope.organizationId ? { id: scope.organizationId } : {}),
        NOT: { id: query.after },
        ...(term ? { OR: [{ name: contains }, { joinCode: contains }, { hospitalEmail: contains }] } : {}),
      },
      include: {
        subscription: true,
        agencyClients: { where: { active: true }, include: { organization: { select: { id: true, name: true } } } },
        agencies: { where: { active: true }, include: { agency: { select: { id: true, name: true } } } },
        departments: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      ...(query.after ? { cursor: { id: query.after } } : {}),
    });
    const plans = new Map((await this.prisma.packagePlan.findMany()).map((plan) => [plan.type, plan]));
    const result = [];
    for (const row of rows) {
      const packagePlan = plans.get(row.accountType);
      const entitled = packagePlan && entitlementsFrom(packagePlan, row.subscription);
      const plan = packagePlan && entitled && { ...packagePlan, maxDoctors: entitled.limits.doctors, maxReceptionists: entitled.limits.receptionists, maxBillers: entitled.limits.billers, maxPatientsPerMonth: entitled.limits.patientsPerMonth };
      const usage = await this.usage(this.prisma, row.id, row.timezone);
      const limit = (used: number, allowed: number | null) => ({ used, allowed, remaining: allowed === null ? null : Math.max(0, allowed - used) });
      result.push({
        id: row.id,
        name: row.name,
        type: row.accountType,
        packageName: plan?.name ?? row.accountType,
        joinCode: row.joinCode,
        hospitalEmail: row.hospitalEmail,
        active: row.status === OrganizationStatus.ACTIVE,
        subscription: row.subscription && {
          cycle: row.subscription.cycle,
          price: row.subscription.price.toFixed(2),
          currency: row.subscription.currency,
          startsAt: row.subscription.startsAt,
          expiresAt: row.subscription.expiresAt,
          expired: row.subscription.expiresAt < new Date(),
          trial: row.subscription.trial,
        },
        limits: plan && {
          doctors: limit(usage.doctors, plan.maxDoctors),
          receptionists: limit(usage.receptionists, plan.maxReceptionists),
          billers: limit(usage.billers, plan.maxBillers),
          patientsThisMonth: limit(usage.patientsThisMonth, plan.maxPatientsPerMonth),
          connections: limit(usage.connections, plan.maxConnections),
        },
        custom: entitled?.custom ?? null,
        portals: entitled?.portals ?? [],
        features: entitled?.features ?? [],
        connectedTo: row.agencyClients.map((connection) => connection.organization),
        agencies: row.agencies.map((connection) => connection.agency),
        departments: row.departments,
      });
    }
    return result;
  }

  async createAccount(dto: CreateAccountDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    if (!isValidTimeZone(dto.timezone)) throw new BadRequestException("Choose a valid time zone.");
    const plan = await this.prisma.packagePlan.findUniqueOrThrow({ where: { type: dto.type } });
    const rate = await this.prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { pkrPerUsd: true, pkrRateAt: true, pkrRateSource: true },
    });
    const now = new Date();
    const slug = `${dto.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "account"}-${now.getTime().toString(36)}`;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const account = await tx.organization.create({
          data: {
            name: dto.name.trim(),
            slug,
            accountType: dto.type,
            joinCode: dto.joinCode?.toUpperCase(),
            hospitalEmail: dto.hospitalEmail.trim().toLowerCase(),
            timezone: dto.timezone,
            currency: dto.currency,
            // Starts with the Super Admin's exchange rate. The account's administrators can change it.
            pkrPerUsd: rate.pkrPerUsd,
            pkrRateAt: rate.pkrRateAt,
            pkrRateSource: rate.pkrRateSource,
            subscription: {
              create: {
                cycle: dto.cycle,
                price: dto.price ?? (dto.cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice),
                currency: plan.currency,
                startsAt: now,
                // Every new account starts with the free week. Renewing starts the paid package.
                expiresAt: addDaysTo(now, ACCOUNT_TRIAL_DAYS),
                trial: true,
              },
            },
          },
        });
        await this.profiles.addSuperAdminsTo(tx, account.id);
        await this.audit(tx, user, account.id, "ACCOUNT_CREATED", "Organization", account.id, { type: dto.type }, ipAddress);
        return { id: account.id, name: account.name, joinCode: account.joinCode };
      });
    } catch (error) {
      throw this.duplicate(error);
    }
  }

  async updateAccount(id: string, dto: UpdateAccountDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    await this.account(id);
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await tx.organization.update({
            where: { id },
            data: {
              name: dto.name?.trim(),
              hospitalEmail: dto.hospitalEmail?.trim().toLowerCase(),
              joinCode: dto.joinCode?.toUpperCase(),
              status: dto.active === undefined ? undefined : dto.active ? OrganizationStatus.ACTIVE : OrganizationStatus.INACTIVE,
            },
          });
          if (dto.active === false) {
            await tx.session.updateMany({ where: { organizationId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "ACCOUNT_CLOSED" } });
          }
          if (dto.active !== undefined) await this.profiles.syncAgency(tx, id);
          await this.audit(tx, user, id, "ACCOUNT_UPDATED", "Organization", id, { fields: Object.keys(dto) }, ipAddress);
        },
        { timeout: 20_000 },
      );
    } catch (error) {
      throw this.duplicate(error);
    }
    return { saved: true };
  }

  /**
   * Super Admin: deletes an account. Nobody can sign in to it again and it leaves every list, but
   * its patients, bills and audit log are kept (health and billing records must be).
   */
  async deleteAccount(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    const account = await this.account(id);
    await this.prisma.$transaction(
      async (tx) => {
        await tx.organization.update({ where: { id }, data: { deletedAt: new Date(), status: OrganizationStatus.INACTIVE } });
        await tx.session.updateMany({ where: { organizationId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "ACCOUNT_DELETED" } });
        await tx.agencyConnection.updateMany({ where: { OR: [{ agencyId: id }, { organizationId: id }], active: true }, data: { active: false } });
        await this.profiles.syncAgency(tx, id);
        await this.audit(tx, user, id, "ACCOUNT_DELETED", "Organization", id, { name: account.name }, ipAddress);
      },
      { timeout: 20_000 },
    );
    return { deleted: true };
  }

  /**
   * How much of its package an account has used, counted the way new IDs are checked: active
   * people, sign-ups waiting for approval, and IDs nobody has used yet all take a place.
   */
  async usageOf(user: AuthenticatedUser, organizationId?: string) {
    const id = organizationId ?? user.organizationId;
    this.assertIn(user, id);
    const account = await this.account(id);
    const packagePlan = await this.prisma.packagePlan.findUniqueOrThrow({ where: { type: account.accountType } });
    const own = await this.prisma.subscription.findUnique({ where: { organizationId: id } });
    const entitled = entitlementsFrom(packagePlan, own);
    const plan = { ...packagePlan, maxDoctors: entitled.limits.doctors, maxReceptionists: entitled.limits.receptionists, maxBillers: entitled.limits.billers, maxPatientsPerMonth: entitled.limits.patientsPerMonth };
    const usage = await this.usage(this.prisma, id, account.timezone);
    const place = async (role: UserRole, allowed: number | null) => ({ used: await this.placesTaken(this.prisma, id, role), allowed });
    return {
      organization: { id, name: account.name },
      type: account.accountType,
      packageName: plan.name,
      admins: await place(UserRole.ADMIN, ADMIN_ACCOUNTS.includes(account.accountType) ? 1 : 0),
      doctors: await place(UserRole.DOCTOR, plan.maxDoctors),
      receptionists: await place(UserRole.RECEPTIONIST, plan.maxReceptionists),
      billers: await place(UserRole.BILLING_SPECIALIST, plan.maxBillers),
      patientsThisMonth: { used: usage.patientsThisMonth, allowed: plan.maxPatientsPerMonth },
    };
  }

  /** Places a role takes in an account. The Super Admin's own profiles don't count. */
  private async placesTaken(client: Tx | PrismaService, organizationId: string, role: UserRole) {
    const people = await client.user.count({
      where: {
        organizationId, role, viaAgencyId: null, deletedAt: null, isSuperAdmin: false,
        status: { in: [UserStatus.ACTIVE, UserStatus.PENDING_APPROVAL] },
        NOT: { primaryUser: { isSuperAdmin: true } },
      },
    });
    const waiting = await client.memberId.count({
      where: { organizationId, role, status: "AVAILABLE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    });
    return people + waiting;
  }

  /** Upgrade, downgrade, or change the price or billing cycle. A new term starts today. */
  async changePackage(id: string, dto: ChangePackageDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    await this.prisma.$transaction(async (tx) => {
      const account = await this.lock(tx, id);
      if (account.accountType === PLATFORM) throw new NotFoundException("That account wasn't found.");
      const plan = await tx.packagePlan.findUniqueOrThrow({ where: { type: dto.type } });
      const usage = await this.usage(tx, id, account.timezone);
      const problems: string[] = [];
      const check = (used: number, allowed: number | null, label: string) => {
        if (allowed !== null && used > allowed) problems.push(`${label}: ${used} in use, but ${plan.name} allows ${allowed}`);
      };
      if (dto.type !== account.accountType) {
        check(usage.doctors, plan.maxDoctors, "Doctors");
        check(usage.receptionists, plan.maxReceptionists, "Receptionists");
        check(usage.billers, plan.maxBillers, "Billers");
        check(usage.connections, plan.maxConnections, "Connected hospitals");
        if (dto.type === AccountType.BILLING_AGENCY && (await tx.patient.count({ where: { organizationId: id } }))) {
          problems.push("A billing agency can't have patient records of its own");
        }
        // This month's new patients don't stop a downgrade. The new limit applies to the next ones.
      }
      if (problems.length) throw new BadRequestException(`This package can't be changed yet. ${problems.join(". ")}.`);
      const now = new Date();
      const data = {
        cycle: dto.cycle,
        price: dto.price ?? (dto.cycle === "YEARLY" ? plan.yearlyPrice : plan.monthlyPrice),
        currency: plan.currency,
        startsAt: now,
        expiresAt: this.addCycle(now, dto.cycle),
        trial: false,
        // A new package brings its own limits. The Super Admin can set custom ones again.
        ...(dto.type !== account.accountType ? { maxDoctors: null, maxReceptionists: null, maxBillers: null, maxPatientsPerMonth: null } : {}),
      };
      await tx.organization.update({ where: { id }, data: { accountType: dto.type } });
      await tx.subscription.upsert({ where: { organizationId: id }, create: { organizationId: id, ...data }, update: data });
      await this.audit(tx, user, id, "PACKAGE_CHANGED", "Organization", id, { from: account.accountType, to: dto.type, cycle: dto.cycle }, ipAddress);
    });
    return { saved: true };
  }

  /** Adds one billing cycle after the current expiry date, or from today if it already expired. */
  async renew(id: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    await this.account(id);
    const expiresAt = await this.prisma.$transaction(async (tx) => {
      // Locked, so clicking twice quickly adds two terms in order instead of losing one.
      await this.lock(tx, id);
      const current = await tx.subscription.findUnique({ where: { organizationId: id } });
      if (!current) throw new BadRequestException("Choose a package for this account first.");
      const from = current.expiresAt > new Date() ? current.expiresAt : new Date();
      const updated = await tx.subscription.update({ where: { organizationId: id }, data: { expiresAt: this.addCycle(from, current.cycle), trial: false } });
      await this.audit(tx, user, id, "PACKAGE_RENEWED", "Organization", id, {}, ipAddress);
      return updated.expiresAt;
    });
    return { expiresAt };
  }

  async connect(agencyId: string, organizationId: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    if (agencyId === organizationId) throw new BadRequestException("Choose a different account.");
    const client = await this.account(organizationId);
    if (client.accountType === AccountType.BILLING_AGENCY) {
      throw new BadRequestException("An agency can connect only to hospitals and solo doctors.");
    }
    await this.prisma.$transaction(
      async (tx) => {
        const agency = await this.lock(tx, agencyId);
        if (agency.accountType !== AccountType.BILLING_AGENCY) throw new BadRequestException("Only billing agencies can connect to other accounts.");
        if (agency.subscription && agency.subscription.expiresAt < new Date()) {
          throw new ForbiddenException({ code: "PACKAGE_LIMIT", message: "This agency's package has expired. Renew it first." });
        }
        const plan = await tx.packagePlan.findUniqueOrThrow({ where: { type: AccountType.BILLING_AGENCY } });
        const others = await tx.agencyConnection.count({ where: { agencyId, active: true, organizationId: { not: organizationId } } });
        if (plan.maxConnections !== null && others >= plan.maxConnections) {
          throw new ForbiddenException({ code: "PACKAGE_LIMIT", message: "Upgrade Package to Connect More Hospitals." });
        }
        await tx.agencyConnection.upsert({
          where: { agencyId_organizationId: { agencyId, organizationId } },
          create: { agencyId, organizationId },
          update: { active: true },
        });
        await this.profiles.syncAgency(tx, agencyId);
        await this.audit(tx, user, organizationId, "AGENCY_CONNECTED", "Organization", agencyId, {}, ipAddress);
      },
      { timeout: 30_000 },
    );
    return { connected: true };
  }

  async disconnect(agencyId: string, organizationId: string, user: AuthenticatedUser, ipAddress?: string) {
    this.assertSuperAdmin(user);
    await this.prisma.$transaction(
      async (tx) => {
        const ended = await tx.agencyConnection.updateMany({ where: { agencyId, organizationId, active: true }, data: { active: false } });
        if (ended.count !== 1) throw new NotFoundException("They aren't connected.");
        await this.profiles.syncAgency(tx, agencyId);
        await this.audit(tx, user, organizationId, "AGENCY_DISCONNECTED", "Organization", agencyId, {}, ipAddress);
      },
      { timeout: 30_000 },
    );
    return { connected: false };
  }

  async addDepartment(dto: DepartmentDto, user: AuthenticatedUser, ipAddress?: string) {
    this.assertIn(user, dto.organizationId);
    const account = await this.account(dto.organizationId);
    if (account.accountType !== AccountType.HOSPITAL) throw new ForbiddenException({ code: "PACKAGE_LIMIT", message: "Upgrade to the Hospital package to use departments." });
    try {
      const row = await this.prisma.department.create({ data: { organizationId: dto.organizationId, name: dto.name.trim() } });
      await this.audit(this.prisma, user, dto.organizationId, "DEPARTMENT_CREATED", "Department", row.id, {}, ipAddress);
      return { id: row.id, name: row.name };
    } catch (error) {
      throw this.duplicate(error);
    }
  }

  async deleteDepartment(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.prisma.department.findFirst({ where: { id, ...this.scope(user) } });
    if (!row) throw new NotFoundException("Department not found.");
    await this.prisma.department.delete({ where: { id } });
    await this.audit(this.prisma, user, row.organizationId, "DEPARTMENT_DELETED", "Department", id, {}, ipAddress);
    return { deleted: true };
  }

  /* ---------- Helpers ---------- */

  private async account(id: string) {
    const row = await this.prisma.organization.findFirst({ where: { id, accountType: { not: PLATFORM }, deletedAt: null } });
    if (!row) throw new NotFoundException("That account wasn't found.");
    return row;
  }

  /** The same lock the database's package rules use, so checks and changes can't overlap. */
  private async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    const row = await tx.organization.findUnique({ where: { id }, include: { subscription: true } });
    if (!row) throw new NotFoundException("That account wasn't found.");
    return row;
  }

  private async usage(client: Tx | PrismaService, organizationId: string, timeZone: string): Promise<Usage> {
    const month = `${zonedParts(new Date(), timeZone).date.slice(0, 7)}-01`;
    const staff = await client.user.groupBy({
      by: ["role"],
      where: { organizationId, status: UserStatus.ACTIVE, viaAgencyId: null },
      _count: true,
    });
    const count = (role: UserRole) => staff.find((row) => row.role === role)?._count ?? 0;
    return {
      doctors: count(UserRole.DOCTOR),
      receptionists: count(UserRole.RECEPTIONIST),
      billers: count(UserRole.BILLING_SPECIALIST),
      patientsThisMonth: await client.patient.count({ where: { organizationId, createdAt: { gte: zonedTimeToUtc(month, "00:00", timeZone) } } }),
      connections: await client.agencyConnection.count({ where: { agencyId: organizationId, active: true } }),
    };
  }

  /** The same day next month or year, or that month's last day: 31 January becomes 28 or 29 February. */
  private addCycle(from: Date, cycle: string) {
    const months = cycle === "YEARLY" ? 12 : 1;
    const result = new Date(from);
    const day = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(day, lastDay));
    return result;
  }

  private presentPlan(plan: PackagePlan) {
    return { ...plan, monthlyPrice: plan.monthlyPrice.toFixed(2), yearlyPrice: plan.yearlyPrice.toFixed(2) };
  }

  private duplicate(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return new ConflictException("That name, code or email is already used.");
    }
    return error;
  }

  /** Recorded in the affected hospital's log, where its own administrator can see it. */
  private async audit(
    client: Tx | PrismaService,
    user: AuthenticatedUser,
    organizationId: string,
    action: string,
    entityType: string,
    entityId: string,
    details: Prisma.InputJsonObject,
    ipAddress?: string,
  ) {
    await client.auditEvent.create({
      data: {
        organizationId,
        actorUserId: await this.profiles.actorIn(client, user, organizationId),
        action,
        entityType,
        entityId,
        details: { ...details, ...(user.isSuperAdmin ? { bySuperAdmin: true } : {}) },
        ipAddress,
      },
    });
  }
}
