// API › Clinical care › patients · business logic (service) · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)
// What it does: Merges a duplicate chart into the one being kept.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Patient, PatientStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

type Tx = Prisma.TransactionClient;
type Table = { updateMany(args: { where: object; data: object }): Promise<{ count: number }>; count(args: { where: object }): Promise<number> };

/** Handled separately below. */
const SPECIAL = new Set(["Patient", "FamilyLink", "InsurancePolicy"]);

/**
 * Every table that points at a patient, read from the database schema itself, so a
 * table added later is included in merges without anyone having to remember it.
 */
export const PATIENT_TABLES = Prisma.dmmf.datamodel.models
  .filter((model) => !SPECIAL.has(model.name))
  .flatMap((model) =>
    model.fields
      .filter((field) => field.kind === "scalar" && /^(patientId|\w+PatientId)$/.test(field.name))
      .map((field) => ({ model: model.name, field: field.name })),
  );

const FILL: Array<keyof Patient> = [
  "dateOfBirth", "sex", "phone", "email", "address", "city", "region", "postalCode",
  "emergencyContactName", "emergencyContactRelationship", "emergencyContactPhone", "referralSource", "referralDetail",
];
const COMBINE = ["allergies", "medications", "medicalHistory"] as const;

/**
 * Merges a duplicate chart into the one being kept. All of its records move, blanks on
 * the kept chart are filled in, and the duplicate stays as an archived, empty record
 * that says where it went.
 */
@Injectable()
export class PatientMergeService {
  constructor(private readonly prisma: PrismaService) {}

  private async pair(keepId: string, duplicateId: string, user: AuthenticatedUser, client: Tx | PrismaService = this.prisma) {
    if (keepId === duplicateId) throw new BadRequestException("Choose two different charts.");
    const rows = await client.patient.findMany({ where: { id: { in: [keepId, duplicateId] }, organizationId: user.organizationId } });
    const keep = rows.find((row) => row.id === keepId);
    const duplicate = rows.find((row) => row.id === duplicateId);
    if (!keep || !duplicate) throw new NotFoundException("Patient not found.");
    if (keep.mergedIntoId || duplicate.mergedIntoId) throw new BadRequestException("One of these charts was already merged.");
    return { keep, duplicate };
  }

  private blockers(keep: Patient, duplicate: Patient): string[] {
    const blockers: string[] = [];
    if (keep.dateOfBirth && duplicate.dateOfBirth && keep.dateOfBirth.toISOString().slice(0, 10) !== duplicate.dateOfBirth.toISOString().slice(0, 10)) {
      blockers.push("The dates of birth are different, so these may be two people. If one is a mistake, correct it first.");
    }
    if (keep.userId && duplicate.userId) {
      blockers.push("Both charts have a portal account. Two sign-ins can't share one chart, so these can't be merged.");
    }
    return blockers;
  }

  /** What merging would do, before anyone confirms it. */
  async preview(keepId: string, duplicateId: string, user: AuthenticatedUser) {
    const { keep, duplicate } = await this.pair(keepId, duplicateId, user);
    const counts = await Promise.all(
      [...PATIENT_TABLES, { model: "InsurancePolicy", field: "patientId" }].map(async ({ model, field }) => ({
        label: model.replace(/([a-z])([A-Z])/g, "$1 $2"),
        count: await this.table(this.prisma, model).count({ where: { organizationId: user.organizationId, [field]: duplicate.id } }),
      })),
    );
    const view = (patient: Patient) => ({
      id: patient.id, name: `${patient.firstName} ${patient.lastName}`,
      dateOfBirth: patient.dateOfBirth?.toISOString().slice(0, 10) ?? null, email: patient.email, phone: patient.phone, hasPortal: Boolean(patient.userId),
    });
    return {
      keep: view(keep),
      duplicate: view(duplicate),
      blockers: this.blockers(keep, duplicate),
      moves: counts.filter((row) => row.count > 0),
      movesPortal: Boolean(duplicate.userId && !keep.userId),
    };
  }

  async merge(keepId: string, duplicateId: string, user: AuthenticatedUser, ipAddress?: string) {
    let moved = 0;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          moved = 0;
          const { keep, duplicate } = await this.pair(keepId, duplicateId, user, tx);
          const blockers = this.blockers(keep, duplicate);
          if (blockers.length) throw new BadRequestException(blockers.join(" "));
          const organizationId = user.organizationId;

          for (const { model, field } of PATIENT_TABLES) {
            moved += (await this.table(tx, model).updateMany({ where: { organizationId, [field]: duplicate.id }, data: { [field]: keep.id } })).count;
          }

          // Only one policy stays primary.
          const hasPrimary = await tx.insurancePolicy.count({ where: { organizationId, patientId: keep.id, isPrimary: true } });
          moved += (await tx.insurancePolicy.updateMany({
            where: { organizationId, patientId: duplicate.id },
            data: { patientId: keep.id, ...(hasPrimary ? { isPrimary: false } : {}) },
          })).count;

          // Family links: skip any that would link the chart to itself or repeat one it has.
          const links = await tx.familyLink.findMany({ where: { organizationId, OR: [{ patientId: duplicate.id }, { guardianId: duplicate.id }] } });
          for (const link of links) {
            const patientId = link.patientId === duplicate.id ? keep.id : link.patientId;
            const guardianId = link.guardianId === duplicate.id ? keep.id : link.guardianId;
            const repeated = patientId !== guardianId && (await tx.familyLink.count({ where: { patientId, guardianId } })) > 0;
            if (patientId === guardianId || repeated) await tx.familyLink.delete({ where: { id: link.id } });
            else await tx.familyLink.update({ where: { id: link.id }, data: { patientId, guardianId } });
          }

          const userId = keep.userId ?? duplicate.userId;
          // The portal account can be linked to only one chart at a time.
          await tx.patient.update({
            where: { id: duplicate.id },
            data: { userId: null, status: PatientStatus.ARCHIVED, mergedIntoId: keep.id, smsOptIn: false },
          });
          await tx.patient.updateMany({ where: { organizationId, mergedIntoId: duplicate.id }, data: { mergedIntoId: keep.id } });

          const data: Record<string, unknown> = { userId };
          for (const field of FILL) if (!keep[field] && duplicate[field]) data[field] = duplicate[field];
          // Never drop safety information: different text from both charts is kept.
          for (const field of COMBINE) {
            const [a, b] = [keep[field]?.trim(), duplicate[field]?.trim()];
            if (b && !a) data[field] = b;
            else if (a && b && a.toLowerCase() !== b.toLowerCase()) data[field] = `${a}\n\nFrom the merged chart: ${b}`;
          }
          // Text consent belongs to the phone number it was given for.
          if (data.phone && duplicate.smsOptIn) Object.assign(data, { smsOptIn: true, smsConsentAt: duplicate.smsConsentAt });
          if (duplicate.smsOptedOutAt && (data.phone || keep.phone === duplicate.phone)) Object.assign(data, { smsOptIn: false, smsOptedOutAt: duplicate.smsOptedOutAt });
          await tx.patient.update({ where: { id: keep.id }, data: data as Prisma.PatientUncheckedUpdateInput });

          await recordAudit(tx, user, "PATIENTS_MERGED", "Patient", keep.id, { details: { mergedPatientId: duplicate.id, recordsMoved: moved }, ipAddress });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("Someone changed one of these charts at the same moment. Nothing was merged; try again.");
      }
      throw error;
    }
    return { patientId: keepId, recordsMoved: moved };
  }

  private table(client: Tx | PrismaService, model: string): Table {
    return (client as unknown as Record<string, Table>)[model.charAt(0).toLowerCase() + model.slice(1)];
  }
}
