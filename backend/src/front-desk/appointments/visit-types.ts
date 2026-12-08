// API › Front desk › appointments · helper · used by: Receptionist, Doctor, Patient and Admin
// What it does: Visit types and their booking rules, plus add-on treatments.
import { BadRequestException } from "@nestjs/common";
import { randomUUID } from "node:crypto";

export const VISIT_TYPE_KEYS = ["NEW_PATIENT", "FOLLOW_UP", "ANNUAL_WELLNESS", "SICK_VISIT", "PROCEDURE", "TELEHEALTH"] as const;
export type VisitTypeKey = (typeof VISIT_TYPE_KEYS)[number];

/** Booking rules for one kind of visit. */
export type VisitTypeRule = {
  /** Patients can book it themselves in the portal. */
  onlineBookable: boolean;
  /** Length in minutes; null uses the provider's default visit length. */
  minutes: number | null;
  /** Kept free after the visit (clean-up, notes). */
  bufferMinutes: number;
  /** Patients can't book online closer than this to the start. */
  minNoticeHours: number;
  /** Most visits of this type per provider per day (null = no limit). */
  maxPerDay: number | null;
  /** Calendar colour, #rrggbb. */
  color: string;
};

const DEFAULT_COLORS: Record<VisitTypeKey, string> = {
  NEW_PATIENT: "#2563eb",
  FOLLOW_UP: "#0d9488",
  ANNUAL_WELLNESS: "#16a34a",
  SICK_VISIT: "#ea580c",
  PROCEDURE: "#9333ea",
  TELEHEALTH: "#0891b2",
};

export function defaultRule(type: VisitTypeKey): VisitTypeRule {
  return { onlineBookable: type !== "PROCEDURE", minutes: null, bufferMinutes: 0, minNoticeHours: 2, maxPerDay: null, color: DEFAULT_COLORS[type] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const intIn = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** Reads stored settings tolerantly (strict=false) or validates input (strict=true). */
export function parseVisitTypeSettings(value: unknown, strict = false): Record<VisitTypeKey, VisitTypeRule> {
  const source = isRecord(value) ? value : {};
  if (strict) {
    const unknown = Object.keys(source).filter((key) => !(VISIT_TYPE_KEYS as readonly string[]).includes(key));
    if (unknown.length) throw new BadRequestException(`Unknown visit type: ${unknown[0]}.`);
  }
  const result = {} as Record<VisitTypeKey, VisitTypeRule>;
  for (const type of VISIT_TYPE_KEYS) {
    const base = defaultRule(type);
    const raw = isRecord(source[type]) ? source[type] : {};
    const fail = (message: string) => {
      if (strict) throw new BadRequestException(`${type.replaceAll("_", " ").toLowerCase()}: ${message}`);
    };
    const rule = { ...base };
    if (raw.onlineBookable !== undefined) {
      if (typeof raw.onlineBookable === "boolean") rule.onlineBookable = raw.onlineBookable;
      else fail("online booking must be on or off.");
    }
    if (raw.minutes !== undefined) {
      if (raw.minutes === null || intIn(raw.minutes, 5, 240)) rule.minutes = raw.minutes as number | null;
      else fail("length must be 5–240 minutes.");
    }
    if (raw.bufferMinutes !== undefined) {
      if (intIn(raw.bufferMinutes, 0, 120)) rule.bufferMinutes = raw.bufferMinutes as number;
      else fail("buffer must be 0–120 minutes.");
    }
    if (raw.minNoticeHours !== undefined) {
      if (intIn(raw.minNoticeHours, 0, 720)) rule.minNoticeHours = raw.minNoticeHours as number;
      else fail("notice must be 0–720 hours.");
    }
    if (raw.maxPerDay !== undefined) {
      if (raw.maxPerDay === null || intIn(raw.maxPerDay, 1, 100)) rule.maxPerDay = raw.maxPerDay as number | null;
      else fail("daily limit must be 1–100.");
    }
    if (raw.color !== undefined) {
      if (typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color)) rule.color = raw.color.toLowerCase();
      else fail("colour must look like #1a2b3c.");
    }
    result[type] = rule;
  }
  return result;
}

export type AddOn = { id: string; name: string; minutes: number; price: string | null };

export function parseAddOns(value: unknown, strict = false): AddOn[] {
  if (!Array.isArray(value)) {
    if (strict) throw new BadRequestException("Add-ons must be a list.");
    return [];
  }
  if (strict && value.length > 30) throw new BadRequestException("Keep it to 30 add-ons or fewer.");
  const result: AddOn[] = [];
  for (const entry of value) {
    const ok =
      isRecord(entry) && typeof entry.name === "string" && entry.name.trim().length >= 2 && entry.name.trim().length <= 80 &&
      intIn(entry.minutes, 0, 120) &&
      (entry.price === undefined || entry.price === null || (typeof entry.price === "string" && /^\d{1,6}(\.\d{1,2})?$/.test(entry.price)) || (typeof entry.price === "number" && entry.price >= 0 && entry.price < 1_000_000));
    if (!ok) {
      if (strict) throw new BadRequestException("Each add-on needs a name, 0–120 extra minutes and an optional price.");
      continue;
    }
    const price = entry.price === undefined || entry.price === null ? null : Number(entry.price).toFixed(2);
    result.push({ id: typeof entry.id === "string" && /^[a-z0-9-]{6,40}$/i.test(entry.id) ? entry.id : randomUUID(), name: (entry.name as string).trim(), minutes: entry.minutes as number, price });
  }
  return result;
}
