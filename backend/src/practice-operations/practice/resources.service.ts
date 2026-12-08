// API › Practice operations › practice · business logic (service) · used by: all staff portals
// What it does: Practice set-up: locations, bookable rooms and shared equipment, and reusable visit-note templates.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { requirePhone } from "../../platform/common/phone";
import { PrismaService } from "../../platform/prisma/prisma.service";

const NOTE_LIBRARY = [
  {
    name: "Follow-up visit (SOAP)",
    chiefComplaint: "Follow-up of ",
    clinicalNote: "Subjective:\n- Since last visit:\n- Current symptoms:\n- Medication adherence / side effects:\n\nObjective:\n- Vitals: BP    HR    Temp    Wt\n- Exam:",
    assessment: "1. \n   Status: improving / stable / worsening",
    plan: "- Medications:\n- Tests ordered:\n- Patient education:\n- Return in    weeks, sooner if worse",
  },
  {
    name: "Annual wellness visit",
    chiefComplaint: "Annual wellness visit",
    clinicalNote: "History reviewed: medical / surgical / family / social\nMedications and allergies reviewed.\nPreventive screening status:\n- Immunizations:\n- Cancer screening:\n- Cardiovascular risk:\nReview of systems: negative except as noted.\n\nExam:\n- Vitals: BP    HR    Wt    BMI\n- General:",
    assessment: "Healthy adult, annual examination.",
    plan: "- Screening ordered:\n- Immunizations given:\n- Counseling: diet, exercise, tobacco/alcohol\n- Return in 12 months",
  },
  {
    name: "Acute sick visit",
    chiefComplaint: "",
    clinicalNote: "HPI: onset, duration, severity, associated symptoms, what makes it better/worse.\n\nExam:\n- Vitals: Temp    HR    RR    SpO2    BP\n- Focused exam:",
    assessment: "",
    plan: "- Treatment:\n- Supportive care:\n- Return precautions explained: return or seek care if\n- Work/school note: yes / no",
  },
];

/**
 * Practice set-up: locations, bookable rooms and shared equipment, and reusable
 * visit-note templates.
 */
@Injectable()
export class ResourcesService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------- Locations & rooms ---------- */

  async list(user: AuthenticatedUser) {
    const [locations, rooms] = await Promise.all([
      this.prisma.location.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
      this.prisma.room.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ kind: "asc" }, { active: "desc" }, { name: "asc" }] }),
    ]);
    return { locations, rooms };
  }

  async saveLocation(id: string | null, input: { name?: string; address?: string | null; phone?: string | null; active?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const name = input.name?.trim();
    if (!id && !name) throw new BadRequestException("Give the location a name.");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const data = {
          name: name || undefined,
          address: input.address === undefined ? undefined : input.address?.trim() || null,
          phone: input.phone === undefined ? undefined : input.phone?.trim() ? requirePhone(input.phone) : null,
          active: input.active,
        };
        const location = id
          ? await this.ownLocation(tx, id, user).then(() => tx.location.update({ where: { id }, data }))
          : await tx.location.create({ data: { ...data, name: name!, organizationId: user.organizationId } });
        await recordAudit(tx, user, id ? "LOCATION_UPDATED" : "LOCATION_CREATED", "Location", location.id, { ipAddress });
        return location;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A location with that name already exists.");
      throw error;
    }
  }

  async saveRoom(id: string | null, input: { name?: string; kind?: string; locationId?: string | null; notes?: string | null; active?: boolean }, user: AuthenticatedUser, ipAddress?: string) {
    const name = input.name?.trim();
    if (!id && !name) throw new BadRequestException("Give it a name.");
    if (input.kind && !["ROOM", "EQUIPMENT"].includes(input.kind)) throw new BadRequestException("Choose room or equipment.");
    if (input.locationId) await this.ownLocation(this.prisma, input.locationId, user);
    return this.prisma.$transaction(async (tx) => {
      const data = {
        name: name || undefined,
        kind: input.kind,
        locationId: input.locationId === undefined ? undefined : input.locationId || null,
        notes: input.notes === undefined ? undefined : input.notes?.trim().slice(0, 300) || null,
        active: input.active,
      };
      if (id) {
        const room = await tx.room.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true } });
        if (!room) throw new NotFoundException("Room not found.");
      }
      const room = id
        ? await tx.room.update({ where: { id }, data })
        : await tx.room.create({ data: { ...data, name: name!, kind: input.kind ?? "ROOM", organizationId: user.organizationId } });
      await recordAudit(tx, user, id ? "ROOM_UPDATED" : "ROOM_CREATED", "Room", room.id, { ipAddress });
      return room;
    });
  }

  /** What's booked in each room and piece of equipment on a day. */
  async schedule(user: AuthenticatedUser, date: string) {
    const from = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(from.getTime())) throw new BadRequestException("Choose a valid date.");
    const to = new Date(from.getTime() + 2 * 86_400_000);
    const appointments = await this.prisma.appointment.findMany({
      where: {
        organizationId: user.organizationId,
        startsAt: { gte: new Date(from.getTime() - 86_400_000), lt: to },
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
        OR: [{ roomId: { not: null } }, { equipmentIds: { isEmpty: false } }],
      },
      select: { id: true, startsAt: true, endsAt: true, roomId: true, equipmentIds: true, patient: { select: { firstName: true, lastName: true } }, provider: { select: { fullName: true } } },
      orderBy: { startsAt: "asc" },
    });
    return appointments;
  }

  private async ownLocation(client: Prisma.TransactionClient | PrismaService, id: string, user: AuthenticatedUser) {
    const location = await client.location.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true } });
    if (!location) throw new NotFoundException("Location not found.");
  }

  /* ---------- Note templates ---------- */

  noteLibrary() {
    return NOTE_LIBRARY.map((template, index) => ({ key: String(index), ...template }));
  }

  listNoteTemplates(user: AuthenticatedUser) {
    return this.prisma.noteTemplate.findMany({ where: { organizationId: user.organizationId }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  }

  async saveNoteTemplate(
    id: string | null,
    input: { name?: string; specialty?: string | null; chiefComplaint?: string | null; clinicalNote?: string | null; assessment?: string | null; plan?: string | null; active?: boolean; fromLibrary?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const base = input.fromLibrary !== undefined ? NOTE_LIBRARY[Number(input.fromLibrary)] : undefined;
    if (input.fromLibrary !== undefined && !base) throw new BadRequestException("Unknown starter template.");
    const text = (value: string | null | undefined, fallback?: string, max = 20_000) =>
      value === undefined ? (fallback === undefined ? undefined : fallback || null) : value?.slice(0, max) || null;
    const data = {
      name: (input.name?.trim() || base?.name || undefined)?.slice(0, 120),
      specialty: text(input.specialty, undefined, 80),
      chiefComplaint: text(input.chiefComplaint, base?.chiefComplaint, 500),
      clinicalNote: text(input.clinicalNote, base?.clinicalNote),
      assessment: text(input.assessment, base?.assessment),
      plan: text(input.plan, base?.plan),
      active: input.active,
    };
    if (!id && !data.name) throw new BadRequestException("Give the template a name.");
    return this.prisma.$transaction(async (tx) => {
      if (id) {
        const existing = await tx.noteTemplate.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true } });
        if (!existing) throw new NotFoundException("Template not found.");
      }
      const template = id
        ? await tx.noteTemplate.update({ where: { id }, data })
        : await tx.noteTemplate.create({ data: { ...data, name: data.name!, organizationId: user.organizationId, createdById: user.id } });
      await recordAudit(tx, user, id ? "NOTE_TEMPLATE_UPDATED" : "NOTE_TEMPLATE_CREATED", "NoteTemplate", template.id, { ipAddress });
      return template;
    });
  }
}
