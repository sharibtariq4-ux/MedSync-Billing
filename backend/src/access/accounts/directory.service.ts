// API › Access › accounts · business logic (service) · used by: Admin panel, sign-up and all portals
// What it does: The current hospital's doctors, and the signed-in person's own details.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { AuthenticatedUser } from "../auth/auth.types";
import { ProfilesService } from "../auth/profiles.service";
import { ChatService } from "../../practice-operations/chat/chat.service";
import { recordAudit } from "../../platform/common/audit";
import { encryptNationalId, maskNationalId } from "../../platform/common/national-id";
import { requirePhone } from "../../platform/common/phone";
import { avatarUrlFor } from "../me/avatar.storage";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { MyDetailsDto } from "./dto/accounts.dto";

/** The current hospital's doctors, and the signed-in person's own details. */
@Injectable()
export class DirectoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly profiles: ProfilesService,
    private readonly chats: ChatService,
  ) {}

  /** Everyone can see every doctor in this hospital. Chat still needs a confirmed, paid appointment. */
  async doctors(user: AuthenticatedUser) {
    const [hospital, doctors, ratings] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { id: true, name: true, currency: true } }),
      this.prisma.provider.findMany({
        where: {
          organizationId: user.organizationId,
          availability: "AVAILABLE",
          // Doctors whose access is off aren't shown. Records with no account can still be booked.
          OR: [{ userId: null }, { user: { status: UserStatus.ACTIVE } }],
        },
        include: {
          department: { select: { name: true } },
          user: { select: { id: true, memberCode: true, avatarKey: true } },
        },
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
      }),
      this.prisma.review.groupBy({
        by: ["providerId"],
        where: { organizationId: user.organizationId, status: "COMPLETED", rating: { not: null } },
        _avg: { rating: true },
        _count: { rating: true },
      }),
    ]);
    const contacts = user.role === UserRole.PATIENT ? await this.chats.contacts(user) : null;
    return {
      hospital,
      doctors: doctors.map((doctor) => {
        const rating = ratings.find((row) => row.providerId === doctor.id);
        const visits = contacts?.appointments.filter((visit) => visit.person.id === doctor.userId) ?? [];
        const open = visits.find((visit) => !visit.lockedReason);
        return {
          id: doctor.id,
          name: doctor.fullName,
          memberCode: doctor.user?.memberCode ?? null,
          avatarUrl: doctor.user ? avatarUrlFor(doctor.user.id, doctor.user.avatarKey) : null,
          specialty: doctor.specialty,
          qualifications: doctor.qualifications,
          experienceYears: doctor.experienceYears,
          consultationFee: doctor.consultationFee?.toFixed(2) ?? null,
          department: doctor.department?.name ?? null,
          location: doctor.location,
          weeklySchedule: doctor.weeklySchedule,
          rating: rating?._avg.rating ? { average: Math.round(rating._avg.rating * 10) / 10, count: rating._count.rating } : null,
          chat: contacts
            ? { appointmentId: open?.id ?? null, lockedReason: open ? null : (visits[0]?.lockedReason ?? "Book an appointment to chat with this doctor.") }
            : null,
        };
      }),
    };
  }

  async myDetails(user: AuthenticatedUser) {
    const main = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.accountId },
      select: {
        memberCode: true, fatherName: true, age: true, ageRecordedAt: true, gender: true, address: true,
        emergencyPhone: true, nationalIdEncrypted: true,
      },
    });
    const here = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        shift: true,
        memberCode: true,
        department: { select: { name: true } },
        organization: { select: { name: true, joinCode: true } },
        providerProfile: { select: { specialty: true, experienceYears: true, qualifications: true, licenseNumber: true, consultationFee: true } },
      },
    });
    const { nationalIdEncrypted, ...details } = main;
    const { providerProfile, organization, ...profile } = here;
    return {
      ...details,
      ...profile,
      nationalIdMasked: maskNationalId(nationalIdEncrypted, this.config.get<string>("DATA_ENCRYPTION_KEY")),
      hospital: { name: organization.name, joinCode: user.role === UserRole.PATIENT ? null : organization.joinCode },
      doctor: providerProfile && { ...providerProfile, consultationFee: providerProfile.consultationFee?.toFixed(2) ?? null },
    };
  }

  /** Personal details are the same in every hospital. A patient's own charts are updated too. */
  async updateMyDetails(dto: MyDetailsDto, user: AuthenticatedUser, ipAddress?: string) {
    const emergencyPhone = dto.emergencyPhone === undefined ? undefined : dto.emergencyPhone.trim() ? requirePhone(dto.emergencyPhone, "emergency contact number") : null;
    if (emergencyPhone === null && user.role === UserRole.PATIENT) throw new BadRequestException("Enter an emergency contact number.");
    const nationalId = dto.nationalId ? encryptNationalId(dto.nationalId, this.config.get<string>("DATA_ENCRYPTION_KEY")) : undefined;
    const text = (value: string | undefined) => (value === undefined ? undefined : value.trim() || null);
    const shared: Prisma.UserUpdateManyMutationInput = {
      fatherName: text(dto.fatherName),
      age: dto.age,
      ageRecordedAt: dto.age === undefined ? undefined : new Date(),
      gender: dto.gender,
      address: text(dto.address),
      emergencyPhone,
      nationalIdEncrypted: nationalId,
    };
    await this.prisma.$transaction(async (tx) => {
      const ids = await this.profiles.ids(user.accountId, tx);
      const changed = await tx.user.updateMany({ where: { id: { in: ids } }, data: shared });
      if (!changed.count) throw new NotFoundException("Account not found.");
      if (user.role === UserRole.PATIENT) {
        await tx.patient.updateMany({
          where: { userId: { in: ids } },
          data: {
            fatherName: shared.fatherName as string | null | undefined,
            age: dto.age,
            ageRecordedAt: dto.age === undefined ? undefined : new Date(),
            sex: dto.gender,
            address: text(dto.address),
            emergencyContactPhone: emergencyPhone,
            nationalIdEncrypted: nationalId,
          },
        });
      }
      await recordAudit(tx, user, "PERSONAL_DETAILS_UPDATED", "User", user.id, { details: { fields: Object.keys(dto) }, ipAddress });
    });
    return this.myDetails(user);
  }
}
