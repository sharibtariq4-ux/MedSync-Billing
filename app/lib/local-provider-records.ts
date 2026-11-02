/**
 * Provider schedules kept in this browser by the Doctor Management preview page.
 * Replaced by the providers API in Stage 6; never treat these as real records.
 */
export type LocalTimeSlot = {
  start: string;
  end: string;
};

export type LocalProvider = {
  id: string;
  fullName: string;
  specialty: string;
  availability: "Available" | "Unavailable" | "On Leave";
  weeklySchedule: Record<string, LocalTimeSlot[]>;
  dateOverrides: Record<
    string,
    { unavailable: boolean; slots: LocalTimeSlot[] }
  >;
};

const STORAGE_KEY = "medsync-doctors";
const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function isTimeSlot(value: unknown): value is LocalTimeSlot {
  if (typeof value !== "object" || value === null) return false;

  const slot = value as Record<string, unknown>;
  return (
    typeof slot.start === "string" &&
    /^\d{2}:\d{2}$/.test(slot.start) &&
    typeof slot.end === "string" &&
    /^\d{2}:\d{2}$/.test(slot.end)
  );
}

export function loadLocalProviders(): LocalProvider[] {
  if (typeof window === "undefined") return [];

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];

    return parsed.flatMap((value): LocalProvider[] => {
      if (typeof value !== "object" || value === null) return [];

      const record = value as Record<string, unknown>;
      if (
        typeof record.id !== "string" ||
        typeof record.fullName !== "string" ||
        typeof record.specialty !== "string"
      ) {
        return [];
      }

      const rawWeekly =
        typeof record.weeklySchedule === "object" &&
        record.weeklySchedule !== null
          ? (record.weeklySchedule as Record<string, unknown>)
          : {};
      const weeklySchedule: Record<string, LocalTimeSlot[]> = {};

      for (const day of DAYS) {
        weeklySchedule[day] = Array.isArray(rawWeekly[day])
          ? rawWeekly[day].filter(isTimeSlot)
          : [];
      }

      const rawOverrides =
        typeof record.dateOverrides === "object" &&
        record.dateOverrides !== null
          ? (record.dateOverrides as Record<string, unknown>)
          : {};
      const dateOverrides: LocalProvider["dateOverrides"] = {};

      for (const [date, rawOverride] of Object.entries(rawOverrides)) {
        if (typeof rawOverride !== "object" || rawOverride === null) continue;

        const override = rawOverride as Record<string, unknown>;
        dateOverrides[date] = {
          unavailable: override.unavailable === true,
          slots: Array.isArray(override.slots)
            ? override.slots.filter(isTimeSlot)
            : [],
        };
      }

      const availability =
        record.availability === "Available" ||
        record.availability === "On Leave"
          ? record.availability
          : "Unavailable";

      return [{
        id: record.id,
        fullName: record.fullName,
        specialty: record.specialty,
        availability,
        weeklySchedule,
        dateOverrides,
      }];
    });
  } catch {
    return [];
  }
}