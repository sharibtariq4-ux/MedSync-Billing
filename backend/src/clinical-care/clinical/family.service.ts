// API › Clinical care › clinical · business logic (service) · used by: Doctor and Patient (health record)
// What it does: Family profiles: a guardian (a patient, usually a parent) linked to family members.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PatientStatus } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const RELATIONSHIPS = {
  CHILD: "Child",
  DEPENDENT: "Dependent",
  SPOUSE: "Spouse / partner",
  PARENT: "Parent",
  SIBLING: "Sibling",
  OTHER: "Other family",
} as const;
type Relationship = keyof typeof RELATIONSHIPS;

export type FamilyLinkInput = {
  memberId?: string;
  newMember?: { firstName?: string; lastName?: string; dateOfBirth?: string; sex?: string };
  relationship?: string;
  portalAccess?: boolean;
};

const personSelect = { id: true, firstName: true, lastName: true, dateOfBirth: true, status: true, userId: true } as const;
const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;

/**
 * Family profiles: a guardian (a patient, usually a parent) linked to family members.
 * With portal access the guardian's portal account can see and book the member's visits.
 */
@Injectable()
export class FamilyService {
  constructor(private readonly prisma: PrismaService) {}

  relationships() {
    return Object.entries(RELATIONSHIPS).map(([code, label]) => ({ code, label }));
  }

  private async patient(id: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { ...personSelect, phone: true, email: true, address: true, city: true, region: true, postalCode: true },
    });
    if (!patient) throw new NotFoundException("Patient not found.");
    return patient;
  }

  private relationship(value: string | undefined): Relationship {
    const code = (value ?? "CHILD").toUpperCase() as Relationship;
    if (!RELATIONSHIPS[code]) throw new BadRequestException("Choose the family relationship.");
    return code;
  }

  async list(patientId: string, user: AuthenticatedUser) {
    await this.patient(patientId, user);
    const links = await this.prisma.familyLink.findMany({
      where: { organizationId: user.organizationId, OR: [{ patientId }, { guardianId: patientId }] },
      include: { patient: { select: personSelect }, guardian: { select: personSelect } },
      orderBy: { createdAt: "asc" },
    });
    return {
      relationships: this.relationships(),
      links: links.map((link) => {
        const asGuardian = link.guardianId === patientId;
        const other = asGuardian ? link.patient : link.guardian;
        return {
          id: link.id,
          // "member": the other person is this patient's family member; "guardian": the other person manages this patient.
          direction: asGuardian ? ("member" as const) : ("guardian" as const),
          relationship: link.relationship,
          relationshipLabel: RELATIONSHIPS[link.relationship as Relationship] ?? link.relationship,
          portalAccess: link.portalAccess,
          other: {
            id: other.id,
            name: fullName(other),
            dateOfBirth: other.dateOfBirth,
            status: other.status,
            hasPortal: Boolean(other.userId),
          },
        };
      }),
    };
  }

  /** Links an existing patient, or creates a new family member sharing the guardian's contact details. */
  async add(guardianId: string, input: FamilyLinkInput, user: AuthenticatedUser, ipAddress?: string) {
    const guardian = await this.patient(guardianId, user);
    const relationship = this.relationship(input.relationship);
    if (Boolean(input.memberId) === Boolean(input.newMember)) throw new BadRequestException("Choose an existing patient or enter the new family member.");

    return this.prisma.$transaction(async (tx) => {
      let memberId = input.memberId;
      let created = false;
      if (memberId) {
        if (memberId === guardian.id) throw new BadRequestException("A patient can't be linked to themselves.");
        const member = await tx.patient.findFirst({ where: { id: memberId, organizationId: user.organizationId }, select: { id: true } });
        if (!member) throw new NotFoundException("Family member not found.");
        const reverse = await tx.familyLink.findFirst({ where: { patientId: guardian.id, guardianId: memberId }, select: { id: true } });
        if (reverse) throw new ConflictException("These two are already linked the other way round. Remove that link first.");
      } else {
        const first = input.newMember?.firstName?.trim();
        const last = input.newMember?.lastName?.trim() || guardian.lastName;
        if (!first || first.length > 80 || last.length > 80) throw new BadRequestException("Enter the family member's first and last name.");
        const dob = input.newMember?.dateOfBirth ? new Date(`${input.newMember.dateOfBirth}T00:00:00.000Z`) : null;
        if (dob && (Number.isNaN(dob.getTime()) || dob.getTime() > Date.now())) throw new BadRequestException("Enter a valid date of birth.");
        const sex = input.newMember?.sex?.trim().slice(0, 20) || null;
        const member = await tx.patient.create({
          data: {
            organizationId: user.organizationId,
            firstName: first,
            lastName: last,
            dateOfBirth: dob,
            sex,
            status: PatientStatus.ACTIVE,
            // Shares the household's contact details; the guardian is the emergency contact.
            phone: guardian.phone,
            address: guardian.address,
            city: guardian.city,
            region: guardian.region,
            postalCode: guardian.postalCode,
            emergencyContactName: fullName(guardian),
            emergencyContactRelationship: relationship === "CHILD" || relationship === "DEPENDENT" ? "Parent / guardian" : RELATIONSHIPS[relationship],
            emergencyContactPhone: guardian.phone,
          },
          select: { id: true },
        });
        memberId = member.id;
        created = true;
        await recordAudit(tx, user, "PATIENT_CREATED", "Patient", member.id, { details: { familyOf: guardian.id }, ipAddress });
      }
      const existing = await tx.familyLink.findFirst({ where: { patientId: memberId, guardianId: guardian.id }, select: { id: true } });
      if (existing) throw new ConflictException("This family member is already linked.");
      const link = await tx.familyLink.create({
        data: {
          organizationId: user.organizationId,
          patientId: memberId!,
          guardianId: guardian.id,
          relationship,
          portalAccess: Boolean(input.portalAccess),
          createdById: user.id,
        },
        select: { id: true },
      });
      await recordAudit(tx, user, "FAMILY_LINKED", "Patient", guardian.id, { details: { memberId, relationship, portalAccess: Boolean(input.portalAccess) }, ipAddress });
      return { id: link.id, memberId, created };
    });
  }

  async update(linkId: string, input: { relationship?: string; portalAccess?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const link = await this.prisma.familyLink.findFirst({ where: { id: linkId, organizationId: user.organizationId }, select: { id: true, guardianId: true } });
    if (!link) throw new NotFoundException("Family link not found.");
    await this.prisma.familyLink.update({
      where: { id: link.id },
      data: {
        ...(input.relationship !== undefined ? { relationship: this.relationship(input.relationship) } : {}),
        ...(input.portalAccess !== undefined ? { portalAccess: input.portalAccess } : {}),
      },
    });
    await recordAudit(this.prisma, user, "FAMILY_LINK_UPDATED", "Patient", link.guardianId, { details: { linkId, ...input }, ipAddress });
    return { id: link.id };
  }

  async remove(linkId: string, user: AuthenticatedUser, ipAddress?: string) {
    const link = await this.prisma.familyLink.findFirst({ where: { id: linkId, organizationId: user.organizationId }, select: { id: true, guardianId: true, patientId: true } });
    if (!link) throw new NotFoundException("Family link not found.");
    await this.prisma.familyLink.delete({ where: { id: link.id } });
    await recordAudit(this.prisma, user, "FAMILY_UNLINKED", "Patient", link.guardianId, { details: { memberId: link.patientId }, ipAddress });
    return { removed: true };
  }

  /* ---------- Portal ---------- */

  /** The signed-in patient and the family members they manage in the portal. */
  async mine(user: AuthenticatedUser) {
    const self = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true, firstName: true, lastName: true } });
    if (!self) return { self: null, members: [] };
    const links = await this.prisma.familyLink.findMany({
      where: { organizationId: user.organizationId, guardianId: self.id, portalAccess: true, patient: { status: PatientStatus.ACTIVE } },
      include: { patient: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true } } },
      orderBy: { createdAt: "asc" },
    });
    return {
      self: { id: self.id, name: fullName(self) },
      members: links.map((link) => ({
        id: link.patient.id,
        name: fullName(link.patient),
        firstName: link.patient.firstName,
        dateOfBirth: link.patient.dateOfBirth,
        relationship: link.relationship,
        relationshipLabel: RELATIONSHIPS[link.relationship as Relationship] ?? link.relationship,
      })),
    };
  }
}
