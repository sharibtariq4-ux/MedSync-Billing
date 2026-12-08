// API › Platform › search · business logic (service) · used by: staff portals (top bar search)
// What it does: Global header search.
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { PrismaService } from "../prisma/prisma.service";

const PATIENT_LIMIT = 6;
const PROVIDER_LIMIT = 5;

export type SearchResults = {
  patients: Array<{
    id: string;
    firstName: string;
    lastName: string;
    dateOfBirth: Date | null;
    status: string;
  }>;
  providers: Array<{ id: string; fullName: string; specialty: string }>;
};

/**
 * Global header search. Each result group is included only when the caller
 * holds the matching read permission, and every query is tenant-scoped.
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: string, user: AuthenticatedUser, ipAddress?: string): Promise<SearchResults> {
    const terms = query.split(/\s+/).filter(Boolean).slice(0, 4);
    const canSearchPatients = user.permissions.includes(Permission.PatientsRead);
    const canSearchProviders = user.permissions.includes(Permission.ProvidersRead);

    const [patients, providers] = await Promise.all([
      canSearchPatients
        ? this.prisma.patient.findMany({
            where: {
              organizationId: user.organizationId,
              // Every term must match some field, so "ann smi" finds Ann Smith.
              AND: terms.map((term): Prisma.PatientWhereInput => ({
                OR: [
                  { firstName: { contains: term, mode: "insensitive" } },
                  { lastName: { contains: term, mode: "insensitive" } },
                  { email: { contains: term, mode: "insensitive" } },
                  { phone: { contains: term } },
                ],
              })),
            },
            select: { id: true, firstName: true, lastName: true, dateOfBirth: true, status: true },
            orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
            take: PATIENT_LIMIT,
          })
        : Promise.resolve([]),
      canSearchProviders
        ? this.prisma.provider.findMany({
            where: {
              organizationId: user.organizationId,
              AND: terms.map((term): Prisma.ProviderWhereInput => ({
                OR: [
                  { fullName: { contains: term, mode: "insensitive" } },
                  { specialty: { contains: term, mode: "insensitive" } },
                ],
              })),
            },
            select: { id: true, fullName: true, specialty: true },
            orderBy: { fullName: "asc" },
            take: PROVIDER_LIMIT,
          })
        : Promise.resolve([]),
    ]);

    if (canSearchPatients) {
      // Patient lookups expose PHI, so they are audited. The query text itself
      // may contain a name, so only its length and the result count are kept.
      await this.prisma.auditEvent.create({
        data: {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "PATIENT_SEARCH",
          entityType: "Patient",
          details: { queryLength: query.length, resultCount: patients.length },
          ipAddress,
        },
      });
    }

    return { patients, providers };
  }
}
