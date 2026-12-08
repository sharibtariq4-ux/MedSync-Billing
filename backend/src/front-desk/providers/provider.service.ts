// API › Front desk › providers · business logic (service) · used by: Receptionist, Doctor and Admin
// What it does: Providers (doctors and clinicians): profiles, working hours and open slots.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, LicenseVerificationStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { fromMinutes, toMinutes, zonedDayRange, zonedParts, zonedTimeToUtc } from "../../platform/common/zoned-time";
import { PrismaService } from "../../platform/prisma/prisma.service";
import {
  CreateProviderDto,
  LicenseVerificationDto,
  UpdateProviderDto,
  UpdateScheduleDto,
} from "./dto/provider.dto";
import { parseDateOverrides, parseWeeklySchedule, windowAllows, windowsForDate } from "./schedule";
import { parseVisitTypeSettings, type VisitTypeKey } from "../appointments/visit-types";

/** Appointments in these states still occupy the provider's time. */
export const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.SCHEDULED,
  AppointmentStatus.CONFIRMED,
  AppointmentStatus.CHECKED_IN,
  AppointmentStatus.IN_PROGRESS,
];

const providerSelect = {
  id: true,
  fullName: true,
  specialty: true,
  npi: true,
  taxonomyCode: true,
  email: true,
  phone: true,
  availability: true,
  defaultVisitMinutes: true,
  location: true,
  qualifications: true,
  licenseNumber: true,
  licenseState: true,
  licenseVerification: true,
  licenseVerifiedAt: true,
  weeklySchedule: true,
  dateOverrides: true,
  supervisorProviderId: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
} satisfies Prisma.ProviderSelect;

type ProviderRecord = Prisma.ProviderGetPayload<{ select: typeof providerSelect }>;

/** NPI check digit: Luhn over "80840" + the first nine digits (CMS standard). */
export function isValidNpi(npi: string): boolean {
  if (!/^\d{10}$/.test(npi)) return false;
  const digits = `80840${npi.slice(0, 9)}`.split("").map(Number);
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = digits[digits.length - 1 - index];
    if (index % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return (10 - (sum % 10)) % 10 === Number(npi[9]);
}

function clean(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

@Injectable()
export class ProviderService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser) {
    const providers = await this.prisma.provider.findMany({
      where: { organizationId: user.organizationId },
      select: providerSelect,
      orderBy: { fullName: "asc" },
    });
    return providers.map((provider) => this.present(provider));
  }

  /** Minimal directory for booking (patients included): no contact or license details. */
  async bookable(user: AuthenticatedUser) {
    return this.prisma.provider.findMany({
      where: { organizationId: user.organizationId, availability: "AVAILABLE" },
      select: { id: true, fullName: true, specialty: true, defaultVisitMinutes: true, location: true },
      orderBy: { fullName: "asc" },
    });
  }

  async get(id: string, user: AuthenticatedUser) {
    const provider = await this.prisma.provider.findFirst({
      where: { id, organizationId: user.organizationId },
      select: providerSelect,
    });
    if (!provider) throw new NotFoundException("Provider not found.");
    return this.present(provider);
  }

  async create(dto: CreateProviderDto, user: AuthenticatedUser, ipAddress?: string) {
    const npi = clean(dto.npi);
    if (npi && !isValidNpi(npi)) throw new BadRequestException("That NPI's check digit is invalid. Check the number.");

    try {
      const provider = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.provider.create({
          data: {
            organizationId: user.organizationId,
            fullName: dto.fullName.trim(),
            specialty: dto.specialty.trim(),
            npi,
            taxonomyCode: clean(dto.taxonomyCode)?.toUpperCase(),
            email: clean(dto.email)?.toLowerCase(),
            phone: clean(dto.phone),
            availability: dto.availability ?? "AVAILABLE",
            defaultVisitMinutes: dto.defaultVisitMinutes ?? 30,
            location: clean(dto.location),
            qualifications: clean(dto.qualifications),
            licenseNumber: clean(dto.licenseNumber),
            licenseState: clean(dto.licenseState),
          },
          select: providerSelect,
        });
        await recordAudit(transaction, user, "PROVIDER_CREATED", "Provider", created.id, { ipAddress });
        return created;
      });
      return this.present(provider);
    } catch (error) {
      this.rethrowNpiConflict(error);
      throw error;
    }
  }

  async update(id: string, dto: UpdateProviderDto, user: AuthenticatedUser, ipAddress?: string) {
    const existing = await this.prisma.provider.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { licenseNumber: true, licenseState: true },
    });
    if (!existing) throw new NotFoundException("Provider not found.");

    const npi = clean(dto.npi);
    if (npi && !isValidNpi(npi)) throw new BadRequestException("That NPI's check digit is invalid. Check the number.");

    let supervisorProviderId: string | null | undefined;
    if (dto.supervisorProviderId !== undefined) {
      supervisorProviderId = dto.supervisorProviderId || null;
      if (supervisorProviderId === id) throw new BadRequestException("A provider can't supervise themselves.");
      if (supervisorProviderId) {
        const supervisor = await this.prisma.provider.findFirst({
          where: { id: supervisorProviderId, organizationId: user.organizationId },
          select: { userId: true, supervisorProviderId: true },
        });
        if (!supervisor) throw new BadRequestException("Choose a supervising provider from your organization.");
        if (!supervisor.userId) throw new BadRequestException("The supervisor needs a linked user account to co-sign notes.");
        if (supervisor.supervisorProviderId === id) throw new BadRequestException("Those two providers can't supervise each other.");
      }
    }

    const data: Prisma.ProviderUpdateInput = {
      supervisorProviderId,
      fullName: dto.fullName?.trim(),
      specialty: dto.specialty?.trim(),
      npi,
      taxonomyCode: dto.taxonomyCode === undefined ? undefined : clean(dto.taxonomyCode)?.toUpperCase() ?? null,
      email: dto.email === undefined ? undefined : clean(dto.email)?.toLowerCase() ?? null,
      phone: clean(dto.phone),
      availability: dto.availability,
      defaultVisitMinutes: dto.defaultVisitMinutes,
      location: clean(dto.location),
      qualifications: clean(dto.qualifications),
      licenseNumber: clean(dto.licenseNumber),
      licenseState: clean(dto.licenseState),
    };
    const licenseNumber = clean(dto.licenseNumber);
    const licenseState = clean(dto.licenseState);
    if (
      (licenseNumber !== undefined && licenseNumber !== existing.licenseNumber) ||
      (licenseState !== undefined && licenseState !== existing.licenseState)
    ) {
      // A changed license is a different license: it must be verified again.
      Object.assign(data, { licenseVerification: LicenseVerificationStatus.NOT_VERIFIED, licenseVerifiedAt: null, licenseVerifiedById: null });
    }

    try {
      const provider = await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.provider.update({ where: { id }, data, select: providerSelect });
        await recordAudit(transaction, user, "PROVIDER_UPDATED", "Provider", id, {
          details: { fields: Object.keys(dto) },
          ipAddress,
        });
        return updated;
      });
      return this.present(provider);
    } catch (error) {
      this.rethrowNpiConflict(error);
      throw error;
    }
  }

  async updateSchedule(id: string, dto: UpdateScheduleDto, user: AuthenticatedUser, ipAddress?: string) {
    const provider = await this.prisma.provider.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { userId: true },
    });
    if (!provider) throw new NotFoundException("Provider not found.");

    const managesAll = user.permissions.includes(Permission.ProvidersManage);
    const managesOwn = user.permissions.includes(Permission.ScheduleManageOwn) && provider.userId === user.id;
    if (!managesAll && !managesOwn) throw new ForbiddenException("You can only change your own schedule.");

    const data: Prisma.ProviderUpdateInput = {};
    if (dto.weeklySchedule !== undefined) {
      data.weeklySchedule = parseWeeklySchedule(dto.weeklySchedule, true) as unknown as Prisma.InputJsonValue;
    }
    if (dto.dateOverrides !== undefined) {
      data.dateOverrides = parseDateOverrides(dto.dateOverrides, true) as unknown as Prisma.InputJsonValue;
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.provider.update({ where: { id }, data, select: providerSelect });
      await recordAudit(transaction, user, "PROVIDER_SCHEDULE_UPDATED", "Provider", id, { ipAddress });
      return result;
    });
    return this.present(updated);
  }

  async linkUser(id: string, userId: string | null, user: AuthenticatedUser, ipAddress?: string) {
    const provider = await this.prisma.provider.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!provider) throw new NotFoundException("Provider not found.");

    if (userId) {
      const doctor = await this.prisma.user.findFirst({
        where: { id: userId, organizationId: user.organizationId },
        select: { role: true, status: true, providerProfile: { select: { id: true } } },
      });
      if (!doctor) throw new NotFoundException("User not found.");
      if (doctor.role !== UserRole.DOCTOR) throw new BadRequestException("Only doctor accounts can be linked to a provider.");
      if (doctor.status !== UserStatus.ACTIVE) throw new BadRequestException("That account is not active.");
      if (doctor.providerProfile && doctor.providerProfile.id !== id) {
        throw new ConflictException("That doctor is already linked to another provider record.");
      }
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.provider.update({
        where: { id },
        data: { user: userId ? { connect: { id_organizationId: { id: userId, organizationId: user.organizationId } } } : { disconnect: true } },
        select: providerSelect,
      });
      await recordAudit(transaction, user, userId ? "PROVIDER_LINKED" : "PROVIDER_UNLINKED", "Provider", id, {
        details: userId ? { userId } : undefined,
        ipAddress,
      });
      return result;
    });
    return this.present(updated);
  }

  async setLicenseVerification(id: string, dto: LicenseVerificationDto, user: AuthenticatedUser, ipAddress?: string) {
    const provider = await this.prisma.provider.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { licenseNumber: true, licenseState: true },
    });
    if (!provider) throw new NotFoundException("Provider not found.");
    if (dto.status === LicenseVerificationStatus.VERIFIED && (!provider.licenseNumber || !provider.licenseState)) {
      throw new BadRequestException("Record the license number and state before marking it verified.");
    }

    const verified = dto.status === LicenseVerificationStatus.VERIFIED;
    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.provider.update({
        where: { id },
        data: {
          licenseVerification: dto.status,
          licenseVerifiedAt: verified ? new Date() : null,
          licenseVerifiedById: verified ? user.id : null,
        },
        select: providerSelect,
      });
      // Records who attested, so the verification is accountable.
      await recordAudit(transaction, user, "PROVIDER_LICENSE_STATUS_SET", "Provider", id, {
        details: { status: dto.status, method: "MANUAL_ADMIN_ATTESTATION" },
        ipAddress,
      });
      return result;
    });
    return this.present(updated);
  }

  /**
   * Bookable slots for one local date in the organization's time zone: working
   * windows minus active appointments, never in the past.
   */
  async availability(id: string, date: string, user: AuthenticatedUser, visitType?: string, extraMinutes = 0) {
    const [provider, organization] = await Promise.all([
      this.prisma.provider.findFirst({
        where: { id, organizationId: user.organizationId },
        select: { availability: true, weeklySchedule: true, dateOverrides: true, defaultVisitMinutes: true, userId: true },
      }),
      this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true, visitTypeSettings: true, onlineBookingDays: true } }),
    ]);
    if (!provider || !organization) throw new NotFoundException("Provider not found.");
    if (Number.isNaN(Date.parse(date))) throw new BadRequestException("Invalid date.");

    const timeZone = organization.timezone;
    const { start, end } = zonedDayRange(date, timeZone);
    const weekday = zonedParts(new Date((start.getTime() + end.getTime()) / 2), timeZone).weekday;
    const patient = user.role === UserRole.PATIENT;
    const rules = parseVisitTypeSettings(organization.visitTypeSettings);
    const rule = visitType ? rules[visitType as VisitTypeKey] : null;
    const empty = (reason: string, windows: ReturnType<typeof windowsForDate> = []) => ({ date, timeZone, windows, slots: [], unavailableReason: reason, minutes: null });

    if (provider.availability !== "AVAILABLE") return empty(provider.availability === "ON_LEAVE" ? "On leave" : "Not accepting appointments");
    if (patient && rule && !rule.onlineBookable) return empty("This kind of visit is booked by phone. Please call the practice.");
    if (patient && start.getTime() > Date.now() + organization.onlineBookingDays * 86_400_000) {
      return empty(`Online booking opens ${organization.onlineBookingDays} days ahead.`);
    }

    const allWindows = windowsForDate(parseWeeklySchedule(provider.weeklySchedule), parseDateOverrides(provider.dateOverrides), date, weekday);
    const windows = allWindows.filter((window) => windowAllows(window, visitType));
    if (!allWindows.length) return empty("Not working this day");
    if (!windows.length) return empty("No hours set aside for this kind of visit on this day", allWindows);

    const [booked, classes, leave] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { organizationId: user.organizationId, providerId: id, status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { lt: end }, endsAt: { gt: start } },
        select: { startsAt: true, endsAt: true, visitType: true },
      }),
      this.prisma.groupSession.findMany({
        where: { organizationId: user.organizationId, providerId: id, status: "SCHEDULED", startsAt: { lt: end }, endsAt: { gt: start } },
        select: { startsAt: true, endsAt: true },
      }),
      provider.userId
        ? this.prisma.timeOff.findFirst({ where: { organizationId: user.organizationId, userId: provider.userId, status: "APPROVED", startDate: { lt: end }, endDate: { gt: start } }, select: { id: true } })
        : null,
    ]);
    if (leave) return empty("Away (approved time off)", allWindows);
    if (rule?.maxPerDay && booked.filter((row) => row.visitType === visitType).length >= rule.maxPerDay) {
      return empty("Fully booked for this kind of visit on this day", windows);
    }

    const length = (rule?.minutes ?? provider.defaultVisitMinutes) + extraMinutes;
    const buffer = rule?.bufferMinutes ?? 0;
    // Each booked visit also blocks its own buffer afterwards.
    const busy = [
      ...booked.map((row) => ({ startsAt: row.startsAt, endsAt: new Date(row.endsAt.getTime() + (rules[row.visitType as VisitTypeKey]?.bufferMinutes ?? 0) * 60_000) })),
      ...classes,
    ];
    const earliest = Date.now() + (patient && rule ? rule.minNoticeHours * 3_600_000 : 0);
    const slots: Array<{ startsAt: string; endsAt: string; time: string }> = [];
    for (const window of windows) {
      for (let minute = toMinutes(window.start); minute + length <= toMinutes(window.end); minute += length + buffer) {
        const slotStart = zonedTimeToUtc(date, fromMinutes(minute), timeZone);
        const slotEnd = new Date(slotStart.getTime() + length * 60_000);
        const blockedUntil = new Date(slotEnd.getTime() + buffer * 60_000);
        if (slotStart.getTime() <= earliest) continue;
        const taken = busy.some((row) => row.startsAt < blockedUntil && row.endsAt > slotStart);
        if (!taken) slots.push({ startsAt: slotStart.toISOString(), endsAt: slotEnd.toISOString(), time: fromMinutes(minute) });
      }
    }

    return { date, timeZone, windows: allWindows, slots, unavailableReason: slots.length ? null : patient && rule?.minNoticeHours ? "No open times (online booking needs some notice)" : null, minutes: length };
  }

  private present(provider: ProviderRecord) {
    return {
      ...provider,
      weeklySchedule: parseWeeklySchedule(provider.weeklySchedule),
      dateOverrides: parseDateOverrides(provider.dateOverrides),
    };
  }

  private rethrowNpiConflict(error: unknown) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new ConflictException("Another provider in your organization already uses that NPI.");
    }
  }
}
