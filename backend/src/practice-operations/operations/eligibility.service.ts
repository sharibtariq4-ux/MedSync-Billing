// API › Practice operations › operations · business logic (service) · used by: Admin and staff (time clock, time off, rooms)
// What it does: Insurance verification recorded by staff from the payer's portal or phone line.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, EligibilityStatus, PatientStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";
import { RecordEligibilityDto } from "./dto/operations.dto";

/** Results that state coverage either way must carry the payer's reference as proof. */
const NEEDS_REFERENCE: EligibilityStatus[] = [EligibilityStatus.VERIFIED_ACTIVE, EligibilityStatus.INACTIVE];

/**
 * Insurance verification recorded by staff from the payer's portal or phone line.
 * Real-time 270/271 checks need a clearinghouse connection, which isn't configured,
 * so nothing here is marked verified without a person recording the payer's answer.
 */
@Injectable()
export class EligibilityService {
  constructor(private readonly prisma: PrismaService) {}

  async worklist(user: AuthenticatedUser) {
    const now = new Date();
    const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
    const patients = await this.prisma.patient.findMany({
      where: { organizationId: user.organizationId, status: PatientStatus.ACTIVE },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dateOfBirth: true,
        policies: {
          where: { isPrimary: true },
          take: 1,
          include: { eligibilityChecks: { orderBy: { checkedAt: "desc" }, take: 1 } },
        },
        appointments: {
          where: { startsAt: { gte: now, lt: weekAhead }, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] } },
          orderBy: { startsAt: "asc" },
          take: 1,
          select: { id: true, startsAt: true },
        },
      },
    });

    const rows = patients.map((patient) => {
      const policy = patient.policies[0];
      const last = policy?.eligibilityChecks[0];
      return {
        patient: { id: patient.id, firstName: patient.firstName, lastName: patient.lastName, dateOfBirth: patient.dateOfBirth },
        nextAppointment: patient.appointments[0] ?? null,
        policy: policy
          ? {
              id: policy.id,
              payerName: policy.payerName,
              memberId: policy.memberId,
              groupNumber: policy.groupNumber,
              effectiveFrom: policy.effectiveFrom,
              effectiveTo: policy.effectiveTo,
              eligibilityStatus: policy.eligibilityStatus,
            }
          : null,
        lastCheck: last ? { status: last.status, checkedAt: last.checkedAt, source: last.source, reference: last.responseReference } : null,
        // Verification older than 30 days is treated as due again.
        due: !last || now.getTime() - last.checkedAt.getTime() > 30 * 86_400_000,
      };
    });
    // Upcoming visits first, then never or not recently verified.
    return rows.sort(
      (a, b) =>
        Number(Boolean(b.nextAppointment)) - Number(Boolean(a.nextAppointment)) ||
        (a.nextAppointment && b.nextAppointment ? a.nextAppointment.startsAt.getTime() - b.nextAppointment.startsAt.getTime() : 0) ||
        Number(b.due) - Number(a.due),
    );
  }

  async history(policyId: string, user: AuthenticatedUser) {
    const policy = await this.prisma.insurancePolicy.findFirst({ where: { id: policyId, organizationId: user.organizationId }, select: { id: true } });
    if (!policy) throw new NotFoundException("Policy not found.");
    const checks = await this.prisma.eligibilityCheck.findMany({ where: { organizationId: user.organizationId, policyId }, orderBy: { checkedAt: "desc" }, take: 50 });
    return checks.map((check) => ({ id: check.id, status: check.status, source: check.source, checkedAt: check.checkedAt, reference: check.responseReference, summary: check.responseSummary }));
  }

  async record(dto: RecordEligibilityDto, user: AuthenticatedUser, ipAddress?: string) {
    const policy = await this.prisma.insurancePolicy.findFirst({ where: { id: dto.policyId, organizationId: user.organizationId }, select: { id: true } });
    if (!policy) throw new NotFoundException("Policy not found.");
    if (NEEDS_REFERENCE.includes(dto.status) && !dto.reference?.trim()) {
      throw new BadRequestException("Enter the payer's reference or call number for this result.");
    }
    const summary: Record<string, string | number> = {};
    if (dto.notes?.trim()) summary.notes = dto.notes.trim();
    if (dto.copay !== undefined) summary.copay = dto.copay.toFixed(2);
    if (dto.deductibleRemaining !== undefined) summary.deductibleRemaining = dto.deductibleRemaining.toFixed(2);
    if (dto.coinsurancePercent !== undefined) summary.coinsurancePercent = dto.coinsurancePercent;

    await this.prisma.$transaction(async (tx) => {
      const check = await tx.eligibilityCheck.create({
        data: {
          organizationId: user.organizationId,
          policyId: policy.id,
          status: dto.status,
          source: `MANUAL_${dto.method}`,
          responseReference: dto.reference?.trim() || null,
          responseSummary: Object.keys(summary).length ? (summary as Prisma.InputJsonValue) : undefined,
        },
      });
      await tx.insurancePolicy.update({ where: { id: policy.id }, data: { eligibilityStatus: dto.status } });
      await recordAudit(tx, user, "ELIGIBILITY_RECORDED", "EligibilityCheck", check.id, { details: { status: dto.status, method: dto.method }, ipAddress });
    });
    return this.history(policy.id, user);
  }
}
