// API › Practice operations › practice · business logic (service) · used by: all staff portals
// What it does: Staff timesheets (clock in/out, breaks, manager edits) and importing patients from another system's CSV export.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

/** RFC 4180 CSV: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim()));
}

/** Column names we recognise, with common spellings from other systems. */
const COLUMNS: Record<string, string[]> = {
  firstName: ["firstname", "first", "givenname", "first name"],
  lastName: ["lastname", "last", "surname", "familyname", "last name"],
  dateOfBirth: ["dateofbirth", "dob", "birthdate", "date of birth", "birth date"],
  sex: ["sex", "gender"],
  phone: ["phone", "mobile", "cell", "phonenumber", "phone number"],
  email: ["email", "emailaddress", "e-mail"],
  address: ["address", "street", "address1", "streetaddress"],
  city: ["city", "town"],
  region: ["state", "region", "province"],
  postalCode: ["zip", "zipcode", "postalcode", "postcode", "postal code"],
  payerName: ["insurance", "payer", "payername", "insurancecompany", "carrier"],
  memberId: ["memberid", "member id", "subscriberid", "policynumber", "insuranceid"],
  groupNumber: ["group", "groupnumber", "group number"],
};

/** Accepts YYYY-MM-DD, MM/DD/YYYY and M/D/YY. */
function parseDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return iso(+match[1], +match[2], +match[3]);
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text);
  if (match) {
    let year = +match[3];
    if (year < 100) year += year > new Date().getFullYear() % 100 ? 1900 : 2000;
    return iso(year, +match[1], +match[2]);
  }
  return null;
}
function iso(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date > new Date() || year < 1900) return null;
  return date.toISOString().slice(0, 10);
}

type ImportRow = {
  line: number;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  values: Record<string, string>;
  problems: string[];
  duplicate: boolean;
};

/**
 * Staff timesheets (clock in/out, breaks, manager edits) and importing patients from
 * another system's CSV export.
 */
@Injectable()
export class OperationsService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------- Timesheets ---------- */

  async myTimesheet(user: AuthenticatedUser) {
    const [open, recent] = await Promise.all([
      this.prisma.timesheet.findFirst({ where: { organizationId: user.organizationId, userId: user.id, clockOut: null }, orderBy: { clockIn: "desc" } }),
      this.prisma.timesheet.findMany({ where: { organizationId: user.organizationId, userId: user.id }, orderBy: { clockIn: "desc" }, take: 30 }),
    ]);
    return { open, recent: recent.map((row) => ({ ...row, hours: this.hours(row) })) };
  }

  async clockIn(user: AuthenticatedUser, ipAddress?: string) {
    if (user.role === UserRole.PATIENT) throw new ForbiddenException("Timesheets are for staff.");
    const open = await this.prisma.timesheet.findFirst({ where: { organizationId: user.organizationId, userId: user.id, clockOut: null }, select: { id: true } });
    if (open) throw new BadRequestException("You're already clocked in.");
    const row = await this.prisma.timesheet.create({ data: { organizationId: user.organizationId, userId: user.id, clockIn: new Date() } });
    await recordAudit(this.prisma, user, "TIMESHEET_CLOCK_IN", "Timesheet", row.id, { ipAddress });
    return row;
  }

  async clockOut(user: AuthenticatedUser, input: { breakMinutes?: number; note?: string }, ipAddress?: string) {
    const open = await this.prisma.timesheet.findFirst({ where: { organizationId: user.organizationId, userId: user.id, clockOut: null } });
    if (!open) throw new BadRequestException("You're not clocked in.");
    const breakMinutes = Math.max(0, Math.min(600, Math.round(input.breakMinutes ?? 0)));
    const row = await this.prisma.timesheet.update({
      where: { id: open.id },
      data: { clockOut: new Date(), breakMinutes, note: input.note?.trim().slice(0, 300) || null },
    });
    await recordAudit(this.prisma, user, "TIMESHEET_CLOCK_OUT", "Timesheet", row.id, { ipAddress });
    return { ...row, hours: this.hours(row) };
  }

  /** Managers: everyone's hours in a period, with totals per person. */
  async report(user: AuthenticatedUser, from: string, to: string) {
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new BadRequestException("Choose a valid period.");
    const rows = await this.prisma.timesheet.findMany({
      where: { organizationId: user.organizationId, clockIn: { gte: start, lte: end } },
      orderBy: { clockIn: "asc" },
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.userId))] } }, select: { id: true, firstName: true, lastName: true, role: true } });
    const people = users.map((person) => {
      const shifts = rows.filter((row) => row.userId === person.id).map((row) => ({ ...row, hours: this.hours(row) }));
      return {
        user: { id: person.id, name: [person.firstName, person.lastName].filter(Boolean).join(" "), role: person.role },
        shifts,
        totalHours: Math.round(shifts.reduce((total, row) => total + (row.hours ?? 0), 0) * 100) / 100,
        openShift: shifts.some((row) => !row.clockOut),
      };
    });
    return { from, to, people: people.sort((a, b) => b.totalHours - a.totalHours) };
  }

  async editShift(id: string, input: { clockIn?: string; clockOut?: string | null; breakMinutes?: number; note?: string | null }, user: AuthenticatedUser, ipAddress?: string) {
    const row = await this.prisma.timesheet.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!row) throw new NotFoundException("Shift not found.");
    const clockIn = input.clockIn ? new Date(input.clockIn) : row.clockIn;
    const clockOut = input.clockOut === undefined ? row.clockOut : input.clockOut ? new Date(input.clockOut) : null;
    if (Number.isNaN(clockIn.getTime()) || (clockOut && Number.isNaN(clockOut.getTime()))) throw new BadRequestException("Invalid time.");
    if (clockOut && clockOut <= clockIn) throw new BadRequestException("Clock-out must be after clock-in.");
    if (clockOut && clockOut.getTime() - clockIn.getTime() > 24 * 3_600_000) throw new BadRequestException("A shift can't be longer than 24 hours.");
    const updated = await this.prisma.timesheet.update({
      where: { id },
      data: {
        clockIn,
        clockOut,
        breakMinutes: input.breakMinutes === undefined ? undefined : Math.max(0, Math.min(600, Math.round(input.breakMinutes))),
        note: input.note === undefined ? undefined : input.note?.trim().slice(0, 300) || null,
        editedById: user.id,
      },
    });
    await recordAudit(this.prisma, user, "TIMESHEET_EDITED", "Timesheet", id, { details: { staffUserId: row.userId }, ipAddress });
    return { ...updated, hours: this.hours(updated) };
  }

  private hours(row: { clockIn: Date; clockOut: Date | null; breakMinutes: number }) {
    if (!row.clockOut) return null;
    return Math.max(0, Math.round(((row.clockOut.getTime() - row.clockIn.getTime()) / 3_600_000 - row.breakMinutes / 60) * 100) / 100);
  }

  /* ---------- Patient import ---------- */

  /**
   * Imports patients from a CSV export. With dryRun the rows are only checked and
   * returned. Existing patients (same name and date of birth) are skipped, never merged.
   */
  async importPatients(csv: string, dryRun: boolean, user: AuthenticatedUser, ipAddress?: string) {
    // Billers bring patient lists over from billing systems, so they may import too.
    if (!user.permissions.includes(Permission.PatientsWrite) && user.role !== UserRole.BILLING_SPECIALIST) throw new ForbiddenException("You do not have permission to add patients.");
    const table = parseCsv(csv);
    if (table.length < 2) throw new BadRequestException("The file needs a header row and at least one patient.");
    if (table.length > 5001) throw new BadRequestException("Import at most 5,000 patients at a time.");
    const header = table[0].map((cell) => cell.trim().toLowerCase().replace(/[_\s.]+/g, " ").trim());
    const columnOf: Record<string, number> = {};
    for (const [key, names] of Object.entries(COLUMNS)) {
      const index = header.findIndex((cell) => names.includes(cell) || names.includes(cell.replace(/\s/g, "")) || cell.replace(/\s/g, "") === key.toLowerCase());
      if (index >= 0) columnOf[key] = index;
    }
    if (columnOf.firstName === undefined || columnOf.lastName === undefined) {
      throw new BadRequestException("Couldn't find first and last name columns. Name them firstName and lastName (or First Name / Last Name).");
    }

    const existing = await this.prisma.patient.findMany({ where: { organizationId: user.organizationId }, select: { firstName: true, lastName: true, dateOfBirth: true } });
    const key = (first: string, last: string, dob: string | null) => `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}|${dob ?? ""}`;
    const known = new Set(existing.map((row) => key(row.firstName, row.lastName, row.dateOfBirth ? row.dateOfBirth.toISOString().slice(0, 10) : null)));
    const inFile = new Set<string>();

    const rows: ImportRow[] = table.slice(1).map((cells, index) => {
      const get = (field: string) => (columnOf[field] !== undefined ? (cells[columnOf[field]] ?? "").trim() : "");
      const values: Record<string, string> = {};
      for (const field of Object.keys(COLUMNS)) values[field] = get(field);
      const problems: string[] = [];
      if (!values.firstName) problems.push("First name is missing.");
      if (!values.lastName) problems.push("Last name is missing.");
      const dob = values.dateOfBirth ? parseDate(values.dateOfBirth) : null;
      if (values.dateOfBirth && !dob) problems.push(`"${values.dateOfBirth}" isn't a valid date of birth.`);
      if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) problems.push(`"${values.email}" isn't a valid email.`);
      if (values.memberId && !values.payerName) problems.push("Member ID given without an insurance name.");
      for (const [field, max] of [["firstName", 100], ["lastName", 100], ["address", 200], ["city", 100], ["phone", 40]] as const) {
        if (values[field].length > max) problems.push(`${field} is too long.`);
      }
      const rowKey = key(values.firstName, values.lastName, dob);
      const duplicate = known.has(rowKey) || inFile.has(rowKey);
      inFile.add(rowKey);
      return { line: index + 2, firstName: values.firstName, lastName: values.lastName, dateOfBirth: dob, values, problems, duplicate };
    });

    const importable = rows.filter((row) => !row.problems.length && !row.duplicate);
    const summary = {
      columns: Object.keys(columnOf),
      total: rows.length,
      ready: importable.length,
      duplicates: rows.filter((row) => row.duplicate).length,
      withProblems: rows.filter((row) => row.problems.length).length,
      rows: rows.slice(0, 200).map(({ values, ...row }) => ({ ...row, payerName: values.payerName || null, email: values.email || null })),
    };
    if (dryRun) return { ...summary, imported: 0 };

    let imported = 0;
    for (let start = 0; start < importable.length; start += 200) {
      const chunk = importable.slice(start, start + 200);
      await this.prisma.$transaction(async (tx) => {
        for (const row of chunk) {
          const value = row.values;
          const patient = await tx.patient.create({
            data: {
              organizationId: user.organizationId,
              firstName: row.firstName,
              lastName: row.lastName,
              dateOfBirth: row.dateOfBirth ? new Date(`${row.dateOfBirth}T00:00:00Z`) : null,
              sex: value.sex || null,
              phone: value.phone || null,
              email: value.email ? value.email.toLowerCase() : null,
              address: value.address || null,
              city: value.city || null,
              region: value.region ? value.region.toUpperCase().slice(0, 40) : null,
              postalCode: value.postalCode || null,
            },
            select: { id: true },
          });
          if (value.payerName) {
            await tx.insurancePolicy.create({
              data: {
                organizationId: user.organizationId,
                patientId: patient.id,
                payerName: value.payerName.slice(0, 120),
                memberId: value.memberId || null,
                groupNumber: value.groupNumber || null,
                isPrimary: true,
              },
            });
          }
          imported += 1;
        }
      });
    }
    await recordAudit(this.prisma, user, "PATIENTS_IMPORTED", "Patient", "import", { details: { imported, skipped: rows.length - imported }, ipAddress });
    return { ...summary, imported };
  }
}
