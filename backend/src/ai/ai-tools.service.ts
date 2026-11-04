import { BadRequestException, Injectable } from "@nestjs/common";
import { AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import { PATIENT_CANCELLATION_NOTICE_HOURS, AppointmentService } from "../appointments/appointment.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { Permission } from "../auth/permissions";
import { StatementService } from "../billing/statement.service";
import { addDays, zonedDayRange, zonedParts } from "../common/zoned-time";
import { PrismaService } from "../prisma/prisma.service";
import { ProviderService } from "../providers/provider.service";

type Input = Record<string, unknown>;
type ToolContext = { user: AuthenticatedUser; timeZone: string; today: string };

/**
 * A read-only MedBot tool. Every tool calls an existing service (or an
 * organization-scoped query) as the signed-in user, so MedBot can never see more
 * than that person could open in the app.
 */
type AiTool = {
  name: string;
  /** Shown in the chat while the tool runs, e.g. "Checking your appointments". */
  label: string;
  description: string;
  roles: UserRole[];
  /** The user needs at least one of these. */
  permissions: Permission[];
  properties: Record<string, unknown>;
  required: string[];
  run: (input: Input, context: ToolContext) => Promise<unknown>;
};

/** Tool results are capped so one lookup can't flood the conversation. */
const MAX_RESULT_CHARS = 16_000;

/* ---------- Input checks (tool input is model output: validate before use) ---------- */

function optionalString(input: Input, key: string, max = 100): string | undefined {
  const value = input[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > max) throw new BadRequestException(`"${key}" must be text of at most ${max} characters.`);
  return value.trim();
}

function requiredString(input: Input, key: string, max = 100): string {
  const value = optionalString(input, key, max);
  if (!value) throw new BadRequestException(`"${key}" is required.`);
  return value;
}

function optionalDate(input: Input, key: string): string | undefined {
  const value = optionalString(input, key, 10);
  if (value !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`"${key}" must be a date like 2026-11-04.`);
  return value;
}

function oneOf<T extends string>(input: Input, key: string, values: readonly T[], fallback: T): T {
  const value = input[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" || !values.includes(value as T)) throw new BadRequestException(`"${key}" must be one of: ${values.join(", ")}.`);
  return value as T;
}

/* ---------- Presentation helpers ---------- */

function localTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(instant);
}

function clock(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(instant);
}

function truncate(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

const ACTIVE: AppointmentStatus[] = [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_PROGRESS];
const P = Permission;
const R = UserRole;

@Injectable()
export class AiToolsService {
  private readonly tools: AiTool[];

  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentService,
    private readonly providers: ProviderService,
    private readonly statements: StatementService,
  ) {
    this.tools = [...this.patientTools(), ...this.frontDeskTools()];
  }

  /** Tools this user may use, in a fixed order (keeps the prompt cache stable). */
  forUser(user: AuthenticatedUser): AiTool[] {
    return this.tools.filter((tool) => tool.roles.includes(user.role) && tool.permissions.some((permission) => user.permissions.includes(permission)));
  }

  definitions(user: AuthenticatedUser): Anthropic.Tool[] {
    return this.forUser(user).map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: { type: "object", properties: tool.properties, required: tool.required, additionalProperties: false },
    }));
  }

  label(name: string): string {
    return this.tools.find((tool) => tool.name === name)?.label ?? "Looking that up";
  }

  /** Runs one tool call. Errors come back as text for the model, never as exceptions. */
  async run(name: string, input: unknown, user: AuthenticatedUser): Promise<{ content: string; isError: boolean }> {
    const tool = this.forUser(user).find((candidate) => candidate.name === name);
    if (!tool) return { content: `The tool "${name}" isn't available to this user.`, isError: true };
    if (typeof input !== "object" || input === null || Array.isArray(input)) return { content: "Tool input must be an object.", isError: true };
    try {
      const organization = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { timezone: true } });
      const timeZone = organization?.timezone ?? "America/New_York";
      const result = await tool.run(input as Input, { user, timeZone, today: zonedParts(new Date(), timeZone).date });
      const text = JSON.stringify(result);
      return {
        content: text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}… [result truncated; ask a narrower question]` : text,
        isError: false,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The lookup failed.";
      return { content: message, isError: true };
    }
  }

  /* ---------- Patient portal ---------- */

  private patientTools(): AiTool[] {
    return [
      {
        name: "get_my_appointments",
        label: "Checking your appointments",
        description:
          "The signed-in patient's own appointments, with date and time in the practice's time zone, clinician, visit type, status, and whether it can still be cancelled online.",
        roles: [R.PATIENT],
        permissions: [P.SelfPortal],
        properties: { when: { type: "string", enum: ["upcoming", "past"], description: "Upcoming (default) or past visits." } },
        required: [],
        run: async (input, { user, timeZone }) => {
          const when = oneOf(input, "when", ["upcoming", "past"] as const, "upcoming");
          const now = new Date().toISOString();
          const list = await this.appointments.list(when === "upcoming" ? { from: now, limit: 20 } : { to: now, limit: 300 }, user);
          const rows = (when === "past" ? list.slice(-20).reverse() : list).map((appointment) => ({
            when: localTime(appointment.startsAt, timeZone),
            clinician: appointment.provider.fullName,
            specialty: appointment.provider.specialty,
            visitType: appointment.visitType,
            reason: appointment.reason,
            location: appointment.location,
            status: appointment.status,
            canCancelOnline: appointment.allowedTransitions.includes(AppointmentStatus.CANCELLED),
          }));
          return { timeZone, onlineCancellationNoticeHours: PATIENT_CANCELLATION_NOTICE_HOURS, appointments: rows };
        },
      },
      {
        name: "get_my_billing",
        label: "Checking your bills",
        description:
          "The signed-in patient's balance, visits billed to insurance (what insurance paid and what they owe), issued statements, payments and refunds. Amounts are US dollar strings.",
        roles: [R.PATIENT],
        permissions: [P.SelfPortal],
        properties: {},
        required: [],
        run: async (_input, { user }) => {
          const billing = await this.statements.myBilling(user);
          return {
            balance: billing.balance,
            onlinePayment: billing.onlinePayment,
            visits: billing.visits.slice(0, 20),
            statements: billing.statements.slice(0, 10),
            payments: billing.payments.slice(0, 10),
            refunds: billing.refunds.slice(0, 10),
          };
        },
      },
      {
        name: "get_my_visit_notes",
        label: "Reading your visit notes",
        description:
          "Signed notes from the signed-in patient's own past visits: reason for visit, assessment, plan, diagnoses and follow-ups. Use to remind the patient what their clinician wrote; never reinterpret it as new advice.",
        roles: [R.PATIENT],
        permissions: [P.SelfPortal],
        properties: {},
        required: [],
        run: async (_input, { user, timeZone }) => {
          const visits = await this.statements.myVisits(user);
          return visits.slice(0, 10).map((visit) => ({
            when: localTime(visit.serviceAt, timeZone),
            clinician: visit.provider.fullName,
            reasonForVisit: visit.chiefComplaint,
            assessment: truncate(visit.assessment, 1500),
            plan: truncate(visit.plan, 1500),
            diagnoses: visit.diagnoses,
            followUps: visit.followUps,
            amended: visit.amended,
          }));
        },
      },
      {
        name: "get_practice_contact",
        label: "Looking up the practice's contact details",
        description: "The practice's name, phone, email, address and time zone. Use when the user needs to contact or visit the practice.",
        roles: [R.PATIENT, R.RECEPTIONIST],
        permissions: [P.SelfPortal, P.AppointmentsRead],
        properties: {},
        required: [],
        run: async (_input, { user }) =>
          this.prisma.organization.findUnique({
            where: { id: user.organizationId },
            select: { name: true, phone: true, contactEmail: true, streetAddress: true, city: true, region: true, postalCode: true, timezone: true },
          }),
      },
      {
        name: "list_clinicians",
        label: "Checking which clinicians are booking",
        description: "Clinicians currently accepting appointments: id, name, specialty, usual visit length and location. Use the id with find_open_slots.",
        roles: [R.PATIENT, R.RECEPTIONIST],
        permissions: [P.SelfPortal, P.AppointmentsRead],
        properties: {},
        required: [],
        run: async (_input, { user }) => this.providers.bookable(user),
      },
      {
        name: "find_open_slots",
        label: "Finding open appointment times",
        description:
          "Open appointment times on one date, for one clinician or every clinician accepting appointments. Times are in the practice's time zone. This only reads availability; it does not book.",
        roles: [R.PATIENT, R.RECEPTIONIST],
        permissions: [P.SelfPortal, P.AppointmentsRead],
        properties: {
          date: { type: "string", description: "Local date, YYYY-MM-DD. Defaults to today." },
          clinicianId: { type: "string", description: "Optional clinician id from list_clinicians." },
        },
        required: [],
        run: async (input, { user, today }) => {
          const date = optionalDate(input, "date") ?? today;
          if (date < today) throw new BadRequestException("That date is in the past.");
          if (date > addDays(today, 180)) throw new BadRequestException("Choose a date within the next six months.");
          const clinicianId = optionalString(input, "clinicianId", 40);
          const clinicians = (await this.providers.bookable(user)).filter((provider) => !clinicianId || provider.id === clinicianId).slice(0, 10);
          if (clinicianId && clinicians.length === 0) throw new BadRequestException("No clinician with that id is accepting appointments.");
          const results = await Promise.all(
            clinicians.map(async (clinician) => {
              const availability = await this.providers.availability(clinician.id, date, user);
              return {
                clinician: clinician.fullName,
                clinicianId: clinician.id,
                specialty: clinician.specialty,
                openTimes: availability.slots.slice(0, 16).map((slot) => slot.time),
                moreTimesAvailable: availability.slots.length > 16,
                note: availability.unavailableReason,
              };
            }),
          );
          return { date, clinicians: results };
        },
      },
    ];
  }

  /* ---------- Front desk ---------- */

  private frontDeskTools(): AiTool[] {
    return [
      {
        name: "get_day_schedule",
        label: "Reading the schedule",
        description:
          "Appointments on one date in the practice's time zone, with patient name, clinician, visit type, status and check-in time, plus counts by status. Optionally for one clinician.",
        roles: [R.RECEPTIONIST],
        permissions: [P.AppointmentsRead],
        properties: {
          date: { type: "string", description: "Local date, YYYY-MM-DD. Defaults to today." },
          clinicianId: { type: "string", description: "Optional clinician id from list_clinicians." },
        },
        required: [],
        run: async (input, { user, timeZone, today }) => {
          const date = optionalDate(input, "date") ?? today;
          const { start, end } = zonedDayRange(date, timeZone);
          const list = await this.appointments.list(
            { from: start.toISOString(), to: end.toISOString(), providerId: optionalString(input, "clinicianId", 40), limit: 200 },
            user,
          );
          const counts: Record<string, number> = {};
          for (const appointment of list) counts[appointment.status] = (counts[appointment.status] ?? 0) + 1;
          return {
            date,
            timeZone,
            counts,
            appointments: list.map((appointment) => ({
              time: clock(appointment.startsAt, timeZone),
              patient: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
              patientId: appointment.patient.id,
              clinician: appointment.provider.fullName,
              visitType: appointment.visitType,
              status: appointment.status,
              checkedInAt: appointment.checkedInAt ? clock(appointment.checkedInAt, timeZone) : null,
            })),
          };
        },
      },
      {
        name: "find_patient",
        label: "Searching patients",
        description:
          "Find patients by name, phone number or date of birth (YYYY-MM-DD). Returns contact details, portal-account status, primary insurance with its eligibility status, and the next upcoming appointment. No clinical information.",
        roles: [R.RECEPTIONIST],
        permissions: [P.PatientsRead],
        properties: { query: { type: "string", description: "A name, phone number or date of birth." } },
        required: ["query"],
        run: async (input, { user, timeZone }) => {
          const query = requiredString(input, "query", 80);
          const digits = query.replace(/\D/g, "");
          let where: Prisma.PatientWhereInput;
          if (/^\d{4}-\d{2}-\d{2}$/.test(query)) {
            where = { dateOfBirth: new Date(`${query}T00:00:00.000Z`) };
          } else if (digits.length >= 4 && digits.length === query.replace(/[\s()+.-]/g, "").length) {
            where = { phone: { contains: digits.slice(-7) } };
          } else {
            const words = query.split(/\s+/).filter(Boolean).slice(0, 3);
            where = {
              AND: words.map((word) => ({
                OR: [{ firstName: { contains: word, mode: "insensitive" } }, { lastName: { contains: word, mode: "insensitive" } }],
              })),
            };
          }
          const patients = await this.prisma.patient.findMany({
            where: { organizationId: user.organizationId, ...where },
            select: {
              id: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, email: true, status: true, userId: true,
              policies: { where: { isPrimary: true }, take: 1, select: { payerName: true, eligibilityStatus: true } },
              appointments: {
                where: { startsAt: { gte: new Date() }, status: { in: ACTIVE } },
                orderBy: { startsAt: "asc" },
                take: 1,
                select: { startsAt: true, provider: { select: { fullName: true } } },
              },
            },
            orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
            take: 10,
          });
          return {
            matches: patients.map((patient) => ({
              patientId: patient.id,
              name: `${patient.firstName} ${patient.lastName}`,
              dateOfBirth: patient.dateOfBirth?.toISOString().slice(0, 10) ?? null,
              phone: patient.phone,
              email: patient.email,
              status: patient.status,
              hasPortalAccount: Boolean(patient.userId),
              primaryInsurance: patient.policies[0] ?? null,
              nextAppointment: patient.appointments[0]
                ? { when: localTime(patient.appointments[0].startsAt, timeZone), clinician: patient.appointments[0].provider.fullName }
                : null,
            })),
            note: patients.length === 10 ? "Showing the first 10 matches; ask for a more specific search." : undefined,
          };
        },
      },
    ];
  }
}
