// API › Clinical care › patients · business logic (service) · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)
// What it does: Patient records: register, search, update and read, scoped to what each role may see.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PatientStatus, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { encryptNationalId } from "../../platform/common/national-id";
import { requirePhone } from "../../platform/common/phone";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { CreatePatientDto } from "./dto/create-patient.dto";
import { UpdatePatientDto } from "./dto/update-patient.dto";

/** The website's API client uses the same number to know when it has every page. */
const PATIENT_PAGE_SIZE = 500;

@Injectable()
export class PatientService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page of patients by name. `after` is the last patient id of the previous page;
   * a page shorter than PATIENT_PAGE_SIZE is the last one.
   */
  async list(user: AuthenticatedUser, after?: string) {
    if (after) {
      const exists = await this.prisma.patient.count({ where: { id: after, organizationId: user.organizationId } });
      // Without this check an unknown id would look like "no more patients".
      if (!exists) throw new BadRequestException("The patient list changed while it was loading. Reload the page.");
    }
    const patients = await this.prisma.patient.findMany({
      where: {
        organizationId: user.organizationId,
        mergedIntoId: null,
        NOT: { id: after },
        ...(user.role === UserRole.PATIENT ? { userId: user.id } : {}),
      },
      select: {
        id: true,
        memberCode: true,
        firstName: true,
        lastName: true,
        fatherName: true,
        age: true,
        ageRecordedAt: true,
        dateOfBirth: true,
        sex: true,
        status: true,
        phone: true,
        email: true,
        address: true,
        city: true,
        region: true,
        postalCode: true,
        referralSource: true,
        referralDetail: true,
        smsOptIn: true,
        smsConsentAt: true,
        smsOptedOutAt: true,
        userId: true,
        ...(this.canViewClinical(user.role)
          ? {
              medicalHistory: true,
              allergies: true,
              medications: true,
              emergencyContactName: true,
              emergencyContactRelationship: true,
              emergencyContactPhone: true,
            }
          : {}),
        policies: {
          where: { isPrimary: true },
          take: 1,
          select: {
            payerName: true,
            memberId: true,
            groupNumber: true,
            policyHolder: true,
            relationship: true,
            effectiveFrom: true,
            effectiveTo: true,
            eligibilityStatus: true,
          },
        },
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      take: PATIENT_PAGE_SIZE,
      ...(after ? { cursor: { id: after } } : {}),
    });
    return patients.map(({ userId, ...patient }) => ({ ...patient, hasPortalAccount: Boolean(userId) }));
  }

  async getById(id: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
        ...(user.role === UserRole.PATIENT ? { userId: user.id } : {}),
      },
      select: {
        id: true,
        memberCode: true,
        firstName: true,
        lastName: true,
        fatherName: true,
        age: true,
        ageRecordedAt: true,
        dateOfBirth: true,
        sex: true,
        status: true,
        phone: true,
        email: true,
        address: true,
        city: true,
        region: true,
        postalCode: true,
        referralSource: true,
        referralDetail: true,
        smsOptIn: true,
        smsConsentAt: true,
        smsOptedOutAt: true,
        mergedIntoId: true,
        userId: true,
        ...(this.canViewClinical(user.role)
          ? {
              medicalHistory: true,
              allergies: true,
              medications: true,
              emergencyContactName: true,
              emergencyContactRelationship: true,
              emergencyContactPhone: true,
            }
          : {}),
        policies: {
          where: { isPrimary: true },
          take: 1,
          select: {
            payerName: true,
            memberId: true,
            groupNumber: true,
            policyHolder: true,
            relationship: true,
            effectiveFrom: true,
            effectiveTo: true,
            eligibilityStatus: true,
          },
        },
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!patient) throw new NotFoundException("Patient record was not found.");
    const { userId, ...rest } = patient;
    return { ...rest, hasPortalAccount: Boolean(userId) };
  }

  create(dto: CreatePatientDto, user: AuthenticatedUser) {
    this.assertClinicalWritePermission(dto, user.role);

    if (
      dto.policyStartDate &&
      dto.policyEndDate &&
      dto.policyEndDate < dto.policyStartDate
    ) {
      throw new BadRequestException("Insurance end date cannot be before its start date.");
    }

    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.create({
        data: {
          organizationId: user.organizationId,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          ...this.identity(dto),
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
          sex: dto.sex?.trim(),
          status: dto.status ?? PatientStatus.ACTIVE,
          phone: dto.phone?.trim(),
          email: dto.email?.trim().toLowerCase(),
          address: dto.address?.trim(),
          city: dto.city?.trim(),
          region: dto.region?.trim(),
          postalCode: dto.postalCode?.trim(),
          medicalHistory: dto.medicalHistory?.trim(),
          allergies: dto.allergies?.trim(),
          medications: dto.medications?.trim(),
          emergencyContactName: dto.emergencyContactName?.trim(),
          emergencyContactRelationship: dto.emergencyContactRelationship?.trim(),
          emergencyContactPhone: dto.emergencyContactPhone?.trim(),
          ...(user.role !== UserRole.PATIENT && dto.referralSource !== undefined && { referralSource: dto.referralSource.trim() || null }),
          ...(user.role !== UserRole.PATIENT && dto.referralDetail !== undefined && { referralDetail: dto.referralDetail.trim() || null }),
          ...(dto.smsOptIn ? { smsOptIn: true, smsConsentAt: new Date() } : {}),
        },
        select: { id: true },
      });

      if (dto.insuranceCompany?.trim()) {
        await transaction.insurancePolicy.create({
          data: {
            organizationId: user.organizationId,
            patientId: patient.id,
            payerName: dto.insuranceCompany.trim(),
            memberId: dto.memberId?.trim() || null,
            groupNumber: dto.groupNumber?.trim(),
            policyHolder: dto.policyHolder?.trim(),
            relationship: dto.policyHolderRelationship?.trim(),
            effectiveFrom: dto.policyStartDate ? new Date(dto.policyStartDate) : undefined,
            effectiveTo: dto.policyEndDate ? new Date(dto.policyEndDate) : undefined,
            isPrimary: true,
          },
        });
      }

      return transaction.patient.findFirstOrThrow({
        where: { id: patient.id, organizationId: user.organizationId },
        omit: { nationalIdEncrypted: true },
        include: {
          policies: {
            where: { isPrimary: true },
            take: 1,
            select: {
              payerName: true,
              memberId: true,
              groupNumber: true,
              policyHolder: true,
              relationship: true,
              effectiveFrom: true,
              effectiveTo: true,
              eligibilityStatus: true,
            },
          },
        },
      });
    });
  }

  async update(id: string, dto: UpdatePatientDto, user: AuthenticatedUser) {
    this.assertClinicalWritePermission(dto, user.role);

    if (
      dto.policyStartDate &&
      dto.policyEndDate &&
      dto.policyEndDate < dto.policyStartDate
    ) {
      throw new BadRequestException("Insurance end date cannot be before its start date.");
    }

    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patient.findFirst({
        where: { id, organizationId: user.organizationId },
        include: { policies: { where: { isPrimary: true }, take: 1 } },
      });
      if (!existing) throw new NotFoundException("Patient record was not found.");

      const updated = await transaction.patient.updateMany({
        where: { id, organizationId: user.organizationId },
        data: {
          firstName: dto.firstName?.trim(),
          lastName: dto.lastName?.trim(),
          ...this.identity(dto),
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
          sex: dto.sex?.trim(),
          status: dto.status,
          phone: dto.phone?.trim(),
          email: dto.email?.trim().toLowerCase(),
          address: dto.address?.trim(),
          city: dto.city?.trim(),
          region: dto.region?.trim(),
          postalCode: dto.postalCode?.trim(),
          medicalHistory: dto.medicalHistory?.trim(),
          allergies: dto.allergies?.trim(),
          medications: dto.medications?.trim(),
          emergencyContactName: dto.emergencyContactName?.trim(),
          emergencyContactRelationship: dto.emergencyContactRelationship?.trim(),
          emergencyContactPhone: dto.emergencyContactPhone?.trim(),
          ...(user.role !== UserRole.PATIENT && dto.referralSource !== undefined && { referralSource: dto.referralSource.trim() || null }),
          ...(user.role !== UserRole.PATIENT && dto.referralDetail !== undefined && { referralDetail: dto.referralDetail.trim() || null }),
          ...(dto.smsOptIn !== undefined && dto.smsOptIn !== existing.smsOptIn
            ? dto.smsOptIn
              ? { smsOptIn: true, smsConsentAt: new Date(), smsOptedOutAt: null }
              : { smsOptIn: false, smsOptedOutAt: new Date() }
            : {}),
        },
      });
      if (updated.count !== 1) throw new NotFoundException("Patient record was not found.");

      if (dto.insuranceCompany !== undefined) {
        const payerName = dto.insuranceCompany.trim();
        const primaryPolicy = existing.policies[0];

        if (!payerName) {
          if (primaryPolicy) {
            await transaction.insurancePolicy.update({
              where: { id: primaryPolicy.id },
              data: { isPrimary: false },
            });
          }
        } else if (primaryPolicy?.payerName === payerName) {
          await transaction.insurancePolicy.update({
            where: { id: primaryPolicy.id },
            data: {
              memberId: dto.memberId?.trim() || null,
              groupNumber: dto.groupNumber?.trim(),
              policyHolder: dto.policyHolder?.trim(),
              relationship: dto.policyHolderRelationship?.trim(),
              effectiveFrom: dto.policyStartDate ? new Date(dto.policyStartDate) : undefined,
              effectiveTo: dto.policyEndDate ? new Date(dto.policyEndDate) : undefined,
            },
          });
        } else {
          if (primaryPolicy) {
            await transaction.insurancePolicy.update({
              where: { id: primaryPolicy.id },
              data: { isPrimary: false },
            });
          }
          await transaction.insurancePolicy.create({
            data: {
              organizationId: user.organizationId,
              patientId: existing.id,
              payerName,
              memberId: dto.memberId?.trim() || null,
              groupNumber: dto.groupNumber?.trim(),
              policyHolder: dto.policyHolder?.trim(),
              relationship: dto.policyHolderRelationship?.trim(),
              effectiveFrom: dto.policyStartDate ? new Date(dto.policyStartDate) : undefined,
              effectiveTo: dto.policyEndDate ? new Date(dto.policyEndDate) : undefined,
              isPrimary: true,
            },
          });
        }
      }

      return transaction.patient.findFirstOrThrow({
        where: { id, organizationId: user.organizationId },
        omit: { nationalIdEncrypted: true },
        include: {
          policies: {
            where: { isPrimary: true },
            take: 1,
            select: {
              payerName: true,
              memberId: true,
              groupNumber: true,
              policyHolder: true,
              relationship: true,
              effectiveFrom: true,
              effectiveTo: true,
              eligibilityStatus: true,
            },
          },
        },
      });
    });
  }

  /** Father's name, age and ID card number. Phone numbers with a country code are checked; older ones are kept. */
  private identity(dto: CreatePatientDto | UpdatePatientDto) {
    if (dto.phone?.trim().startsWith("+")) requirePhone(dto.phone);
    return {
      fatherName: dto.fatherName === undefined ? undefined : dto.fatherName.trim() || null,
      ...(dto.age === undefined ? {} : { age: dto.age, ageRecordedAt: new Date() }),
      ...(dto.nationalId?.trim() ? { nationalIdEncrypted: encryptNationalId(dto.nationalId, process.env.DATA_ENCRYPTION_KEY) } : {}),
    };
  }

  private canViewClinical(role: UserRole): boolean {
    return role === UserRole.DOCTOR || role === UserRole.PATIENT;
  }

  private assertClinicalWritePermission(
    dto: CreatePatientDto | UpdatePatientDto,
    role: UserRole,
  ): void {
    const hasClinicalContent = Boolean(
      dto.medicalHistory?.trim() || dto.allergies?.trim() || dto.medications?.trim(),
    );

    if (hasClinicalContent && !this.canViewClinical(role)) {
      throw new ForbiddenException(
        "This role cannot create or change clinical history, allergy, or medication data.",
      );
    }
  }
}