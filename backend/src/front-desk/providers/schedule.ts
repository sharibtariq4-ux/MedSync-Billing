// API › Front desk › providers · helper · used by: Receptionist, Doctor and Admin
// What it does: Weekly working hours, date overrides and availability tags, and reading them safely.
import { BadRequestException } from "@nestjs/common";
import { DATE_PATTERN, TIME_PATTERN, toMinutes, WEEKDAYS, type Weekday } from "../../platform/common/zoned-time";
import { VISIT_TYPE_KEYS } from "../appointments/visit-types";

/** visitTypes: availability tag limiting the window to these visit types (absent = any). */
export type TimeWindow = { start: string; end: string; visitTypes?: string[] };
export type WeeklySchedule = Record<Weekday, TimeWindow[]>;
export type DateOverride = { unavailable: true } | { unavailable: false; slots: TimeWindow[] };
export type DateOverrides = Record<string, DateOverride>;

export const PROVIDER_AVAILABILITY = ["AVAILABLE", "UNAVAILABLE", "ON_LEAVE"] as const;
export type ProviderAvailability = (typeof PROVIDER_AVAILABILITY)[number];

const MAX_WINDOWS_PER_DAY = 4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWindows(value: unknown, where: string, strict: boolean): TimeWindow[] {
  if (!Array.isArray(value)) {
    if (strict && value !== undefined) throw new BadRequestException(`${where} must be a list of time ranges.`);
    return [];
  }
  if (strict && value.length > MAX_WINDOWS_PER_DAY) {
    throw new BadRequestException(`${where} can have at most ${MAX_WINDOWS_PER_DAY} time ranges.`);
  }

  const windows: TimeWindow[] = [];
  for (const entry of value) {
    const start = isRecord(entry) ? entry.start : undefined;
    const end = isRecord(entry) ? entry.end : undefined;
    const valid =
      typeof start === "string" && typeof end === "string" &&
      TIME_PATTERN.test(start) && TIME_PATTERN.test(end) && toMinutes(end) > toMinutes(start);
    if (!valid) {
      if (strict) throw new BadRequestException(`${where} has an invalid time range (use HH:mm, end after start).`);
      continue;
    }
    const tags = isRecord(entry) ? entry.visitTypes : undefined;
    let visitTypes: string[] | undefined;
    if (Array.isArray(tags) && tags.length) {
      const valid = tags.filter((tag): tag is string => typeof tag === "string" && (VISIT_TYPE_KEYS as readonly string[]).includes(tag));
      if (strict && valid.length !== tags.length) throw new BadRequestException(`${where} has an unknown visit type.`);
      if (valid.length) visitTypes = [...new Set(valid)];
    }
    windows.push(visitTypes ? { start, end, visitTypes } : { start, end });
  }

  windows.sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  for (let index = 1; index < windows.length; index++) {
    if (toMinutes(windows[index].start) < toMinutes(windows[index - 1].end)) {
      if (strict) throw new BadRequestException(`${where} has overlapping time ranges.`);
    }
  }
  return windows;
}

/** strict=true validates user input; strict=false tolerantly reads stored JSON. */
export function parseWeeklySchedule(value: unknown, strict = false): WeeklySchedule {
  if (strict && !isRecord(value)) throw new BadRequestException("Weekly schedule must be an object keyed by weekday.");
  const source = isRecord(value) ? value : {};
  if (strict) {
    const unknown = Object.keys(source).filter((key) => !(WEEKDAYS as readonly string[]).includes(key));
    if (unknown.length) throw new BadRequestException(`Unknown weekday: ${unknown[0]}.`);
  }
  return Object.fromEntries(
    WEEKDAYS.map((day) => [day, parseWindows(source[day], `${day[0].toUpperCase()}${day.slice(1)}`, strict)]),
  ) as WeeklySchedule;
}

export function parseDateOverrides(value: unknown, strict = false): DateOverrides {
  if (strict && !isRecord(value)) throw new BadRequestException("Date exceptions must be an object keyed by date.");
  const source = isRecord(value) ? value : {};
  const result: DateOverrides = {};
  for (const [date, entry] of Object.entries(source)) {
    if (!DATE_PATTERN.test(date) || Number.isNaN(Date.parse(date))) {
      if (strict) throw new BadRequestException(`Invalid exception date: ${date}.`);
      continue;
    }
    if (isRecord(entry) && entry.unavailable === true) {
      result[date] = { unavailable: true };
    } else if (isRecord(entry)) {
      result[date] = { unavailable: false, slots: parseWindows(entry.slots, `Exception on ${date}`, strict) };
    } else if (strict) {
      throw new BadRequestException(`Invalid exception for ${date}.`);
    }
  }
  if (strict && Object.keys(result).length > 366) throw new BadRequestException("Too many date exceptions.");
  return result;
}

/** Working windows for a local date: the date exception wins over the weekly pattern. */
/** Whether a window allows a visit type (untagged windows allow any). */
export function windowAllows(window: TimeWindow, visitType: string | undefined) {
  return !window.visitTypes?.length || !visitType || window.visitTypes.includes(visitType);
}

export function windowsForDate(
  weekly: WeeklySchedule,
  overrides: DateOverrides,
  date: string,
  weekday: Weekday,
): TimeWindow[] {
  const override = overrides[date];
  if (override) return override.unavailable ? [] : override.slots;
  return weekly[weekday];
}
