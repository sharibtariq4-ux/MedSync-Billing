/**
 * User preferences live in User.preferences (JSON). Stored values are always
 * merged over these defaults, so new preference keys never need a migration
 * and malformed stored data can never break the UI.
 */
export const THEMES = ["light", "dark", "system"] as const;
export const DENSITIES = ["comfortable", "compact", "spacious"] as const;
/** Visual themes layered over light/dark. "none" is the classic MedSync look. */
export const SKINS = ["none", "cyberpunk", "robotic", "anime", "galaxy", "gaming"] as const;
export const MOTIONS = ["full", "subtle", "reduced", "none"] as const;
export const ACCENTS = ["blue", "teal", "violet", "emerald", "amber"] as const;
export const NOTIFICATION_CATEGORIES = ["appointments", "patients", "billing", "team", "security"] as const;

export type Theme = (typeof THEMES)[number];
export type Density = (typeof DENSITIES)[number];
export type Skin = (typeof SKINS)[number];
export type Motion = (typeof MOTIONS)[number];
export type Accent = (typeof ACCENTS)[number];
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type ChannelPreference = { inApp: boolean; email: boolean };

export type Preferences = {
  appearance: {
    theme: Theme;
    density: Density;
    sidebarCollapsed: boolean;
    skin: Skin;
    motion: Motion;
    accent: Accent;
    /** Show the theme's character companion, where the theme has one. */
    companion: boolean;
  };
  /** null means "use the organization's time zone". */
  general: { timeZone: string | null };
  notifications: Record<NotificationCategory, ChannelPreference>;
};

export const DEFAULT_PREFERENCES: Preferences = {
  appearance: { theme: "system", density: "comfortable", sidebarCollapsed: false, skin: "none", motion: "subtle", accent: "blue", companion: true },
  general: { timeZone: null },
  notifications: {
    appointments: { inApp: true, email: true },
    patients: { inApp: true, email: false },
    billing: { inApp: true, email: false },
    team: { inApp: true, email: false },
    security: { inApp: true, email: true },
  },
};

/** Security alerts are always delivered in-app and cannot be switched off. */
export const MANDATORY_IN_APP: readonly NotificationCategory[] = ["security"];

/** Which category each notification type belongs to, for preference filtering. */
export const NOTIFICATION_TYPE_CATEGORY: Record<string, NotificationCategory> = {
  PATIENT_SELF_REGISTERED: "patients",
  INVITATION_ACCEPTED: "team",
  PASSWORD_CHANGED: "security",
  ACCESS_CHANGED: "security",
  CHAT_MESSAGE: "appointments",
  CONSULTATION_FEE: "billing",
  APPOINTMENT_BOOKED: "appointments",
  APPOINTMENT_RESCHEDULED: "appointments",
  APPOINTMENT_CANCELLED: "appointments",
  PATIENT_CHECKED_IN: "appointments",
  FOLLOW_UP_REQUESTED: "appointments",
  ENCOUNTER_SIGNED: "billing",
  ENCOUNTER_AMENDED: "billing",
  CODING_QUERY: "billing",
  CODING_QUERY_ANSWERED: "billing",
  CLAIM_DENIED: "billing",
  CLAIM_REJECTED: "billing",
  CLAIM_ASSIGNED: "billing",
  CLAIM_FILING_DEADLINE: "billing",
  APPEAL_DEADLINE: "billing",
  DENIAL_ASSIGNED: "billing",
  NOTE_UNSIGNED: "billing",
  ELIGIBILITY_REMINDER: "appointments",
  APPOINTMENT_REMINDER: "appointments",
  STATEMENT_ISSUED: "billing",
  PATIENT_MESSAGE: "patients",
  CARE_TEAM_MESSAGE: "appointments",
  CARE_PLAN_CHECK_IN: "patients",
  COSIGN_REQUESTED: "billing",
  ENCOUNTER_COSIGNED: "billing",
  DOCUMENT_SHARED: "appointments",
  FORMS_REQUESTED: "appointments",
  FORM_COMPLETED: "patients",
  LAB_RESULT_SHARED: "appointments",
  LETTER_SHARED: "appointments",
  LOW_RATING: "patients",
  LOW_STOCK: "team",
  MEMBERSHIP_DUES: "billing",
  MISSED_VISIT_FEE: "billing",
  BALANCE_REMINDER: "billing",
  ONLINE_PAYMENT: "billing",
  CASE_ASSIGNED: "team",
  CASE_OVERDUE: "team",
  REPORT_READY: "team",
  RETURN_VISIT: "appointments",
  AUTOPAY_FAILED: "billing",
  AUTOPAY_UPCOMING: "billing",
  PATIENT_DOCUMENT_UPLOADED: "patients",
  REVIEW_REQUESTED: "appointments",
  REVIEW_REPLY: "appointments",
  STAFF_ACCESS_REQUESTED: "team",
  TASK_ASSIGNED: "team",
  TASK_COMPLETED: "team",
  TIME_OFF_DECIDED: "team",
  TIME_OFF_REQUESTED: "team",
  WAITLIST_JOINED: "appointments",
  WAITLIST_MATCH: "appointments",
  WAITLIST_OFFER: "appointments",
  QUEUE_JOINED: "appointments",
  QUEUE_NEXT: "appointments",
  QUEUE_CALLED: "appointments",
  QUEUE_APPROACHING: "appointments",
  QUEUE_SELF_JOINED: "patients",
  APPOINTMENT_STARTING: "appointments",
  MEETING_SCHEDULED: "appointments",
  MEETING_REMINDER: "appointments",
  MEETING_CANCELLED: "appointments",
  CALL_STARTED: "appointments",
  PATIENT_UPDATE: "appointments",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function resolvePreferences(raw: unknown): Preferences {
  const stored = isRecord(raw) ? raw : {};
  const appearance = isRecord(stored.appearance) ? stored.appearance : {};
  const general = isRecord(stored.general) ? stored.general : {};
  const notifications = isRecord(stored.notifications) ? stored.notifications : {};

  const resolvedNotifications = {} as Preferences["notifications"];
  for (const category of NOTIFICATION_CATEGORIES) {
    const entry = isRecord(notifications[category]) ? notifications[category] : {};
    const fallback = DEFAULT_PREFERENCES.notifications[category];
    resolvedNotifications[category] = {
      inApp: MANDATORY_IN_APP.includes(category)
        ? true
        : typeof entry.inApp === "boolean" ? entry.inApp : fallback.inApp,
      email: typeof entry.email === "boolean" ? entry.email : fallback.email,
    };
  }

  return {
    appearance: {
      theme: pick(appearance.theme, THEMES, DEFAULT_PREFERENCES.appearance.theme),
      density: pick(appearance.density, DENSITIES, DEFAULT_PREFERENCES.appearance.density),
      sidebarCollapsed:
        typeof appearance.sidebarCollapsed === "boolean"
          ? appearance.sidebarCollapsed
          : DEFAULT_PREFERENCES.appearance.sidebarCollapsed,
      skin: pick(appearance.skin, SKINS, DEFAULT_PREFERENCES.appearance.skin),
      motion: pick(appearance.motion, MOTIONS, DEFAULT_PREFERENCES.appearance.motion),
      accent: pick(appearance.accent, ACCENTS, DEFAULT_PREFERENCES.appearance.accent),
      companion: typeof appearance.companion === "boolean" ? appearance.companion : DEFAULT_PREFERENCES.appearance.companion,
    },
    general: {
      timeZone:
        typeof general.timeZone === "string" && isValidTimeZone(general.timeZone) ? general.timeZone : null,
    },
    notifications: resolvedNotifications,
  };
}

/** Deep-merges a validated partial update over the user's current preferences. */
export function mergePreferences(current: Preferences, patch: DeepPartial<Preferences>): Preferences {
  const notifications = { ...current.notifications };
  for (const category of NOTIFICATION_CATEGORIES) {
    const update = patch.notifications?.[category];
    if (update) notifications[category] = { ...notifications[category], ...stripUndefined(update) };
  }
  return resolvePreferences({
    appearance: { ...current.appearance, ...stripUndefined(patch.appearance ?? {}) },
    general: { ...current.general, ...(patch.general && "timeZone" in patch.general ? { timeZone: patch.general.timeZone } : {}) },
    notifications,
  });
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
