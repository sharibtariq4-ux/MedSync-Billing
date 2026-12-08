// API › Clinical care › patients · business logic (service) · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)
// What it does: Patient export for staff, and the medical chart billers and doctors use to code visits and prepare claims.
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { displayCode } from "../encounters/code-format";
import { PrismaService } from "../../platform/prisma/prisma.service";

const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : "");

/** Who sees insurance details in an export, and who sees clinical history. */
const INSURANCE_ROLES: UserRole[] = [UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.BILLING_SPECIALIST, UserRole.DOCTOR];
const CLINICAL_EXPORT_ROLES: UserRole[] = [UserRole.DOCTOR];
/** Who may open a patient's medical chart (coded visits, problems, medicines, allergies). */
const CHART_ROLES: UserRole[] = [UserRole.DOCTOR, UserRole.BILLING_SPECIALIST];

/**
 * Patient export for staff, and the medical chart billers and doctors use to code visits and
 * prepare claims. Each role gets only the columns and sections it may see, and both are audited.
 */
@Injectable()
export class PatientChartService {
  constructor(private readonly prisma: PrismaService) {}

  async export(user: AuthenticatedUser, ipAddress?: string) {
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("Patients can't export the patient list.");
    const insurance = INSURANCE_ROLES.includes(user.role);
    const clinical = CLINICAL_EXPORT_ROLES.includes(user.role);
    const patients = await this.prisma.patient.findMany({
      where: { organizationId: user.organizationId, mergedIntoId: null },
      select: {
        memberCode: true, firstName: true, lastName: true, fatherName: true, dateOfBirth: true, age: true, sex: true, status: true,
        phone: true, email: true, address: true, city: true, region: true, postalCode: true, createdAt: true,
        emergencyContactName: true, emergencyContactPhone: true,
        medicalHistory: clinical, allergies: clinical, medications: clinical,
        policies: { where: { isPrimary: true }, take: 1, select: { payerName: true, memberId: true, groupNumber: true, policyHolder: true, relationship: true, eligibilityStatus: true } },
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: 20_000,
    });
    const columns = [
      "Patient ID", "First name", "Last name", "Father's name", "Date of birth", "Age", "Sex", "Status",
      "Phone", "Email", "Address", "City", "State / region", "Postal code", "Emergency contact", "Emergency phone",
      ...(insurance ? ["Insurance", "Member ID", "Group number", "Policy holder", "Relationship", "Eligibility"] : []),
      ...(clinical ? ["Medical history", "Allergies", "Medications"] : []),
      "Added on",
    ];
    const rows = patients.map((patient) => {
      const policy = insurance ? patient.policies[0] : undefined;
      return [
        patient.memberCode ?? "", patient.firstName, patient.lastName, patient.fatherName ?? "", day(patient.dateOfBirth), patient.age ?? "", patient.sex ?? "", patient.status,
        patient.phone ?? "", patient.email ?? "", patient.address ?? "", patient.city ?? "", patient.region ?? "", patient.postalCode ?? "",
        patient.emergencyContactName ?? "", patient.emergencyContactPhone ?? "",
        ...(insurance ? [policy?.payerName ?? "", policy?.memberId ?? "", policy?.groupNumber ?? "", policy?.policyHolder ?? "", policy?.relationship ?? "", policy?.eligibilityStatus ?? ""] : []),
        ...(clinical ? [patient.medicalHistory ?? "", patient.allergies ?? "", patient.medications ?? ""] : []),
        day(patient.createdAt),
      ];
    });
    await recordAudit(this.prisma, user, "PATIENTS_EXPORTED", "Patient", "export", { details: { count: rows.length, insurance, clinical }, ipAddress });
    return { columns, rows, includesInsurance: insurance, includesClinical: clinical };
  }

  /** The chart for coding and claims: visits with their codes, problems, medicines, allergies and claims. */
  async chart(patientId: string, user: AuthenticatedUser, ipAddress?: string) {
    if (!CHART_ROLES.includes(user.role)) throw new ForbiddenException("Medical charts are for doctors and billers.");
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: user.organizationId },
      select: {
        id: true, memberCode: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, phone: true, status: true,
        medicalHistory: true, allergies: true, medications: true,
        policies: { where: { isPrimary: true }, take: 1, select: { payerName: true, memberId: true, groupNumber: true, eligibilityStatus: true } },
      },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    const [items, encounters, claims] = await Promise.all([
      this.prisma.clinicalItem.findMany({
        where: { organizationId: user.organizationId, patientId, status: { not: "ENTERED_IN_ERROR" }, kind: { in: ["PROBLEM", "MEDICATION", "ALLERGY"] } },
        select: { id: true, kind: true, name: true, status: true, code: true, severity: true, reaction: true, dose: true, frequency: true, startDate: true },
        orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
      }),
      this.prisma.encounter.findMany({
        where: { organizationId: user.organizationId, patientId },
        select: {
          id: true, serviceAt: true, status: true, codingStatus: true, signedAt: true, chiefComplaint: true, clinicalNote: true, assessment: true, plan: true,
          provider: { select: { fullName: true } },
          diagnoses: { orderBy: { sequence: "asc" }, select: { code: true, description: true, sequence: true, source: true } },
          procedures: { select: { code: true, codeSystem: true, description: true, units: true, modifiers: true } },
        },
        orderBy: { serviceAt: "desc" },
        take: 100,
      }),
      this.prisma.claim.findMany({
        where: { organizationId: user.organizationId, patientId },
        select: { id: true, claimNumber: true, status: true, serviceDate: true, payerName: true, encounterId: true, lines: { select: { chargeAmount: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    await recordAudit(this.prisma, user, "CHART_VIEWED", "Patient", patientId, { ipAddress });
    return {
      patient: { ...patient, policy: patient.policies[0] ?? null, policies: undefined },
      problems: items.filter((item) => item.kind === "PROBLEM").map((item) => ({ ...item, code: item.code ? displayCode("ICD10CM", item.code) : null })),
      medications: items.filter((item) => item.kind === "MEDICATION"),
      allergies: items.filter((item) => item.kind === "ALLERGY"),
      encounters: encounters.map((encounter) => ({
        id: encounter.id,
        serviceAt: encounter.serviceAt,
        status: encounter.status,
        codingStatus: encounter.codingStatus,
        doctor: encounter.provider.fullName,
        chiefComplaint: encounter.chiefComplaint,
        // Notes are shown once signed: an unsigned note is still a draft.
        note: encounter.signedAt ? { clinicalNote: encounter.clinicalNote, assessment: encounter.assessment, plan: encounter.plan } : null,
        diagnoses: encounter.diagnoses.map((row) => ({ ...row, display: displayCode("ICD10CM", row.code) })),
        procedures: encounter.procedures.map((row) => ({ ...row, units: Number(row.units) })),
        claims: claims.filter((claim) => claim.encounterId === encounter.id).map((claim) => ({ id: claim.id, claimNumber: claim.claimNumber, status: claim.status })),
      })),
      claims: claims.map((claim) => ({
        id: claim.id, claimNumber: claim.claimNumber, status: claim.status, serviceDate: claim.serviceDate, payerName: claim.payerName, encounterId: claim.encounterId,
        total: claim.lines.reduce((sum, line) => sum + Number(line.chargeAmount), 0).toFixed(2),
      })),
    };
  }
}
