// API › Clinical care › clinical · business logic (service) · used by: Doctor and Patient (health record)
// What it does: Structured vital signs: one set per visit, shown on the encounter and as a trend on the patient's record.
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { EncounterStatus, Prisma } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { recordAudit } from "../../platform/common/audit";
import { PrismaService } from "../../platform/prisma/prisma.service";

export type VitalsInput = {
  systolic?: number | null;
  diastolic?: number | null;
  pulse?: number | null;
  respiratoryRate?: number | null;
  temperatureF?: number | null;
  spo2?: number | null;
  weightLb?: number | null;
  heightIn?: number | null;
  painScore?: number | null;
  note?: string | null;
};

/** Accepted ranges: wide enough for real patients, narrow enough to catch typos. */
const RANGES: Record<Exclude<keyof VitalsInput, "note">, { min: number; max: number; label: string; integer: boolean }> = {
  systolic: { min: 50, max: 300, label: "Systolic blood pressure", integer: true },
  diastolic: { min: 20, max: 200, label: "Diastolic blood pressure", integer: true },
  pulse: { min: 20, max: 300, label: "Pulse", integer: true },
  respiratoryRate: { min: 4, max: 80, label: "Respiratory rate", integer: true },
  temperatureF: { min: 85, max: 115, label: "Temperature (°F)", integer: false },
  spo2: { min: 50, max: 100, label: "Oxygen saturation", integer: true },
  weightLb: { min: 0.5, max: 1500, label: "Weight (lb)", integer: false },
  heightIn: { min: 8, max: 100, label: "Height (in)", integer: false },
  painScore: { min: 0, max: 10, label: "Pain score", integer: true },
};

type Row = Prisma.VitalSignsGetPayload<object>;

const num = (value: Prisma.Decimal | number | null) => (value === null ? null : Number(value));

/** BMI from pounds and inches, to one decimal. */
export function bmi(weightLb: number | null, heightIn: number | null): number | null {
  if (!weightLb || !heightIn) return null;
  return Math.round(((703 * weightLb) / (heightIn * heightIn)) * 10) / 10;
}

/** Plain-language flags for readings outside the usual adult range. */
export function vitalFlags(row: { systolic: number | null; diastolic: number | null; pulse: number | null; respiratoryRate: number | null; temperatureF: number | null; spo2: number | null; bmi: number | null }) {
  const flags: Array<{ field: string; level: "high" | "low"; message: string }> = [];
  const { systolic, diastolic } = row;
  if ((systolic ?? 0) >= 180 || (diastolic ?? 0) >= 120) flags.push({ field: "bp", level: "high", message: "Blood pressure in the crisis range (180/120 or above)" });
  else if ((systolic ?? 0) >= 140 || (diastolic ?? 0) >= 90) flags.push({ field: "bp", level: "high", message: "High blood pressure (140/90 or above)" });
  else if (systolic !== null && systolic < 90) flags.push({ field: "bp", level: "low", message: "Low blood pressure (systolic under 90)" });
  if (row.pulse !== null && row.pulse > 100) flags.push({ field: "pulse", level: "high", message: "Fast pulse (over 100)" });
  if (row.pulse !== null && row.pulse < 50) flags.push({ field: "pulse", level: "low", message: "Slow pulse (under 50)" });
  if (row.respiratoryRate !== null && row.respiratoryRate > 20) flags.push({ field: "respiratoryRate", level: "high", message: "Fast breathing (over 20)" });
  if (row.temperatureF !== null && row.temperatureF >= 100.4) flags.push({ field: "temperatureF", level: "high", message: "Fever (100.4 °F or above)" });
  if (row.temperatureF !== null && row.temperatureF < 95) flags.push({ field: "temperatureF", level: "low", message: "Low temperature (under 95 °F)" });
  if (row.spo2 !== null && row.spo2 < 92) flags.push({ field: "spo2", level: "low", message: "Low oxygen saturation (under 92%)" });
  if (row.bmi !== null && row.bmi >= 30) flags.push({ field: "bmi", level: "high", message: "BMI in the obese range (30 or above)" });
  if (row.bmi !== null && row.bmi < 18.5) flags.push({ field: "bmi", level: "low", message: "BMI underweight (under 18.5)" });
  return flags;
}

/** One-line summary used in notes ({vitals} smart field) and lists. */
export function vitalsSummary(row: { systolic: number | null; diastolic: number | null; pulse: number | null; respiratoryRate: number | null; temperatureF: number | null; spo2: number | null; weightLb: number | null; heightIn: number | null; bmi: number | null; painScore: number | null }) {
  const parts: string[] = [];
  if (row.systolic !== null && row.diastolic !== null) parts.push(`BP ${row.systolic}/${row.diastolic}`);
  if (row.pulse !== null) parts.push(`HR ${row.pulse}`);
  if (row.respiratoryRate !== null) parts.push(`RR ${row.respiratoryRate}`);
  if (row.temperatureF !== null) parts.push(`Temp ${row.temperatureF.toFixed(1)} °F`);
  if (row.spo2 !== null) parts.push(`SpO2 ${row.spo2}%`);
  if (row.weightLb !== null) parts.push(`Wt ${row.weightLb} lb`);
  if (row.heightIn !== null) parts.push(`Ht ${row.heightIn} in`);
  if (row.bmi !== null) parts.push(`BMI ${row.bmi}`);
  if (row.painScore !== null) parts.push(`Pain ${row.painScore}/10`);
  return parts.join(", ");
}

/**
 * Structured vital signs: one set per visit, shown on the encounter and as a trend
 * on the patient's record. Clinical data: clinicians only.
 */
@Injectable()
export class VitalsService {
  constructor(private readonly prisma: PrismaService) {}

  present(row: Row) {
    const values = {
      systolic: row.systolic,
      diastolic: row.diastolic,
      pulse: row.pulse,
      respiratoryRate: row.respiratoryRate,
      temperatureF: num(row.temperatureF),
      spo2: row.spo2,
      weightLb: num(row.weightLb),
      heightIn: num(row.heightIn),
      painScore: row.painScore,
    };
    const computedBmi = bmi(values.weightLb, values.heightIn);
    const full = { ...values, bmi: computedBmi };
    return {
      id: row.id,
      encounterId: row.encounterId,
      recordedAt: row.recordedAt,
      ...full,
      note: row.note,
      summary: vitalsSummary(full),
      flags: vitalFlags(full),
    };
  }

  private async encounter(id: string, user: AuthenticatedUser) {
    const encounter = await this.prisma.encounter.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { id: true, patientId: true, status: true, serviceAt: true },
    });
    if (!encounter) throw new NotFoundException("Encounter not found.");
    return encounter;
  }

  async forEncounter(encounterId: string, user: AuthenticatedUser) {
    const encounter = await this.encounter(encounterId, user);
    const row = await this.prisma.vitalSigns.findFirst({ where: { organizationId: user.organizationId, encounterId: encounter.id } });
    return {
      vitals: row ? this.present(row) : null,
      editable: encounter.status !== EncounterStatus.SIGNED && encounter.status !== EncounterStatus.AMENDED,
    };
  }

  private clean(input: VitalsInput) {
    const data: Record<string, number | string | null> = {};
    for (const [field, range] of Object.entries(RANGES) as Array<[keyof typeof RANGES, (typeof RANGES)[keyof typeof RANGES]]>) {
      const value = input[field];
      if (value === undefined || value === null || (value as unknown) === "") {
        data[field] = null;
        continue;
      }
      if (typeof value !== "number" || !Number.isFinite(value)) throw new BadRequestException(`${range.label} must be a number.`);
      if (value < range.min || value > range.max) throw new BadRequestException(`${range.label} should be between ${range.min} and ${range.max}. Check the reading.`);
      if (range.integer && !Number.isInteger(value)) throw new BadRequestException(`${range.label} must be a whole number.`);
      data[field] = range.integer ? value : Math.round(value * 100) / 100;
    }
    if ((data.systolic === null) !== (data.diastolic === null)) throw new BadRequestException("Enter both blood pressure numbers, or neither.");
    if (data.systolic !== null && data.diastolic !== null && (data.diastolic as number) >= (data.systolic as number)) {
      throw new BadRequestException("The diastolic pressure should be lower than the systolic.");
    }
    const note = input.note?.trim() ?? "";
    if (note.length > 500) throw new BadRequestException("Keep the vitals note under 500 characters.");
    data.note = note || null;
    if (Object.entries(data).every(([key, value]) => key === "note" || value === null)) throw new BadRequestException("Enter at least one reading.");
    return data;
  }

  async save(encounterId: string, input: VitalsInput, user: AuthenticatedUser, ipAddress?: string) {
    const encounter = await this.encounter(encounterId, user);
    if (encounter.status === EncounterStatus.SIGNED || encounter.status === EncounterStatus.AMENDED) {
      throw new BadRequestException("This note is signed. Add an amendment to record changes.");
    }
    const data = this.clean(input) as Prisma.VitalSignsUncheckedUpdateInput;
    const saved = await this.prisma.$transaction(async (tx) => {
      const row = await tx.vitalSigns.upsert({
        where: { encounterId: encounter.id },
        create: {
          ...(data as Prisma.VitalSignsUncheckedCreateInput),
          organizationId: user.organizationId,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          recordedById: user.id,
          recordedAt: new Date(),
        },
        update: { ...data, recordedById: user.id },
      });
      await recordAudit(tx, user, "VITALS_RECORDED", "Encounter", encounter.id, { ipAddress });
      return row;
    });
    return { vitals: this.present(saved), editable: true };
  }

  /** Readings over time for the patient's record, newest first. */
  async forPatient(patientId: string, user: AuthenticatedUser) {
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient not found.");
    const rows = await this.prisma.vitalSigns.findMany({
      where: { organizationId: user.organizationId, patientId },
      orderBy: { recordedAt: "desc" },
    });
    return { readings: rows.map((row) => this.present(row)) };
  }
}
