// Website › shared logic (lib)
// What it does: The main connection to the API: signs requests, handles errors, and holds most data types and calls.
import type { AnyAccountType } from "./accounts-client";
import type { ApiRole } from "./roles";

/**
 * Same-origin base path. next.config.ts forwards /api/v1/* to the NestJS API, so
 * the HttpOnly session cookies are first-party and never readable by scripts.
 */
const API_BASE_PATH = "/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Field-level validation messages, when the API returned them. */
    readonly details: string[] = [],
    /** Machine-readable reason, e.g. EMAIL_NOT_VERIFIED or CODE_EXPIRED. */
    readonly code?: string,
    /** Any other fields the API returned with the error. */
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type SessionUser = {
  id: string;
  organizationId: string;
  email: string;
  role: ApiRole;
};

export type Theme = "light" | "dark" | "system";
export type Density = "comfortable" | "compact" | "spacious";
export type Skin = "none" | "cyberpunk" | "robotic" | "anime" | "galaxy" | "gaming";
export type Motion = "full" | "subtle" | "reduced" | "none";
export type Accent = "blue" | "teal" | "violet" | "emerald" | "amber";
export type NotificationCategory = "appointments" | "patients" | "billing" | "team" | "security";

/** Always fully resolved by the server (defaults merged in). */
export type Preferences = {
  appearance: { theme: Theme; density: Density; sidebarCollapsed: boolean; skin: Skin; motion: Motion; accent: Accent; companion: boolean };
  general: { timeZone: string | null };
  notifications: Record<NotificationCategory, { inApp: boolean; email: boolean }>;
};

export type PreferencesPatch = {
  appearance?: Partial<Preferences["appearance"]>;
  general?: Partial<Preferences["general"]>;
  notifications?: Partial<Record<NotificationCategory, Partial<{ inApp: boolean; email: boolean }>>>;
};

export type Feature = "EMAIL_SHARING" | "WHATSAPP_SHARING" | "QR_CODES" | "LOGIN_ACTIVITY";
export type Entitlements = {
  planName: string;
  portals: ApiRole[];
  features: Feature[];
  limits: { doctors: number | null; receptionists: number | null; billers: number | null; patientsPerMonth: number | null; admins: number | null };
};

export type CurrentUser = SessionUser & {
  firstName: string | null;
  lastName: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  preferences: Preferences;
  /** PAT-1001, DOC-2001, REC-3001, BILL-4001 or ADM-0001. The same in every hospital. */
  memberCode: string | null;
  isSuperAdmin: boolean;
  /** Every hospital this person can open. `organization` is the one that's open now. */
  hospitals: Array<{ id: string; name: string; accountType: AnyAccountType }>;
  organization: {
    name: string; slug: string; timezone: string; idleTimeoutMinutes?: number; accountType: AnyAccountType; currency: string; pkrPerUsd: string | null; pkrRateAt: string | null; pkrRateSource: string | null;
    /** The hospital code, email and WhatsApp number shown on every profile page. */
    joinCode?: string | null; hospitalEmail?: string | null; whatsappNumber?: string | null;
  };
  /** The patient's own plan, or the account's package. Null when there's none. */
  plan: null | { kind: "PATIENT" | "ACCOUNT"; trial: boolean; endsAt: string; ended: boolean; daysLeft: number };
  patientId: string | null;
  provider: { id: string; specialty: string } | null;
  permissions: string[];
  /** Two-step sign-in: on for this account, and whether the organization requires it. */
  twoFactor?: { enabled: boolean; required: boolean };
  /** Signed in with the hospital's starter key: their own password (and maybe email) comes first. */
  firstSignIn?: { needsEmail: boolean; confirmHospital?: boolean } | null;
  /** What the hospital's plan includes. Null in the Super Admin's own workspace. */
  entitlements?: Entitlements | null;
};

/* ---------- Starter keys ---------- */

export type StarterKey = { id: string; label: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };
export const listStarterKeys = () => apiRequest<{ keys: StarterKey[]; firstSignIns: number }>("/starter-keys");
export const createStarterKey = (input: { label?: string; key?: string }) =>
  apiRequest<StarterKey & { key: string }>("/starter-keys", { method: "POST", body: JSON.stringify(input) });
export const revokeStarterKey = (id: string) => apiRequest<{ revoked: true }>(`/starter-keys/${id}`, { method: "DELETE" });
/** After signing in with a starter key. */
export const chooseFirstPassword = (input: { password: string; email?: string; hospitalName?: string; hospitalEmail?: string; hospitalCode?: string }) =>
  apiRequest<{ saved: true }>("/auth/first-password", { method: "POST", body: JSON.stringify(input) });

export type ApiPatientRecord = {
  id: string;
  memberCode: string | null;
  fatherName: string | null;
  /** Age in years on ageRecordedAt, for patients with no date of birth. */
  age: number | null;
  ageRecordedAt: string | null;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  sex?: string | null;
  status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  phone: string | null;
  email: string | null;
  address?: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  medicalHistory?: string | null;
  allergies?: string | null;
  medications?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  /** How the patient heard about the practice (staff only). */
  referralSource?: string | null;
  referralDetail?: string | null;
  smsOptIn?: boolean;
  smsConsentAt?: string | null;
  smsOptedOutAt?: string | null;
  policies: Array<{
    payerName: string;
    memberId: string | null;
    groupNumber: string | null;
    policyHolder: string | null;
    relationship: string | null;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    eligibilityStatus: string;
  }>;
  createdAt: string;
  updatedAt?: string;
  /** Set when this duplicate chart was merged into another one. */
  mergedIntoId?: string | null;
  /** Whether a patient portal account is linked to this chart. */
  hasPortalAccount: boolean;
};

export type PatientPayload = {
  firstName: string;
  lastName: string;
  fatherName?: string;
  age?: number;
  /** CNIC or other ID card number. It's saved encrypted and never sent back. */
  nationalId?: string;
  dateOfBirth?: string;
  sex?: string;
  status?: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  insuranceCompany?: string;
  memberId?: string;
  groupNumber?: string;
  policyHolder?: string;
  policyHolderRelationship?: string;
  policyStartDate?: string;
  policyEndDate?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  /** "" clears it. */
  referralSource?: string;
  referralDetail?: string;
  /** Consent to appointment texts. */
  smsOptIn?: boolean;
  medicalHistory?: string;
  allergies?: string;
  medications?: string;
};

export type InvitationPreview = {
  email: string;
  role: ApiRole;
  firstName: string | null;
  lastName: string | null;
  organizationName: string;
  expiresAt: string;
};

type RequestOptions = RequestInit & {
  /** Skip the automatic refresh-and-retry on 401 (used by auth endpoints themselves). */
  skipRefresh?: boolean;
};

const SERVICE_UNAVAILABLE =
  "MedSync could not reach its secure service. Check your connection and try again.";

async function send(path: string, init: RequestOptions): Promise<Response> {
  const { skipRefresh: _skipRefresh, ...requestInit } = init;
  void _skipRefresh;
  try {
    return await fetch(`${API_BASE_PATH}${path}`, {
      ...requestInit,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        // FormData sets its own multipart boundary; only JSON strings get a JSON content type.
        ...(typeof requestInit.body === "string" ? { "Content-Type": "application/json" } : {}),
        Accept: "application/json",
        ...requestInit.headers,
      },
    });
  } catch {
    throw new ApiError(SERVICE_UNAVAILABLE, 0);
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const value: unknown = await response.json().catch(() => null);
  const body = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const raw = body.message ?? null;
  const code = typeof body.code === "string" ? body.code : undefined;

  // Nest validation errors arrive as an array of messages.
  if (Array.isArray(raw)) {
    const details = raw.filter((item): item is string => typeof item === "string");
    return new ApiError(details[0] ?? "Please check the highlighted information.", response.status, details);
  }
  if (typeof raw === "string") return new ApiError(raw, response.status, [], code, body);
  // The API always answers with JSON. Plain text means the website couldn't reach it.
  if (response.status >= 500 && value === null) {
    return new ApiError(
      process.env.NODE_ENV === "development"
        ? "The MedSync API isn't running, so nothing can load or sign in. Stop the website, then run \"npm run dev\" in the main project folder. It starts both."
        : SERVICE_UNAVAILABLE,
      response.status,
    );
  }
  if (response.status >= 500) {
    return new ApiError("Something went wrong on our side. Please try again shortly.", response.status);
  }
  return new ApiError(`The request could not be completed (${response.status}).`, response.status);
}

// One refresh at a time per tab: concurrent 401s share the same refresh call.
let refreshInFlight: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshInFlight ??= send("/auth/refresh", { method: "POST", skipRefresh: true })
    .then((response) => response.ok || response.status === 401)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export async function apiRequest<T>(path: string, init: RequestOptions = {}): Promise<T> {
  let response = await send(path, init);

  if (response.status === 401 && !init.skipRefresh) {
    // Even when this tab's refresh is refused, another tab may have just rotated
    // the session and updated the shared cookies, so retry once either way.
    if (await refreshSession()) response = await send(path, init);
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Downloads a file response (CSV exports), refreshing the session once like apiRequest. */
export async function apiDownload(path: string): Promise<{ blob: Blob; filename: string }> {
  let response = await send(path, { headers: { Accept: "text/csv" } });
  if (response.status === 401 && (await refreshSession())) response = await send(path, { headers: { Accept: "text/csv" } });
  if (!response.ok) throw await toApiError(response);
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "export.csv";
  return { blob: await response.blob(), filename };
}

/* ---------- Authentication ---------- */

/**
 * Signs in with an ID (PAT-1001) or email. Administrators need both, so `email` is sent too.
 * With a portal, the server refuses accounts whose role doesn't match it.
 */
/** hospital: "Your hospital", its email or code. Administrators must use the code. */
export function login(identifier: string, password: string, portal?: ApiRole, email?: string, hospital?: string) {
  // With two-step sign-in on, the password step returns a short-lived challenge instead of a session.
  return apiRequest<{ user: SessionUser } | { twoFactorRequired: true; challenge: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ identifier, email, password, portal, hospital: hospital || undefined }),
    skipRefresh: true,
  });
}

/** Second sign-in step: a 6-digit authenticator code or a recovery code. */
export function loginTwoFactor(challenge: string, code: string) {
  return apiRequest<{ user: SessionUser }>("/auth/login/two-factor", {
    method: "POST",
    body: JSON.stringify({ challenge, code }),
    skipRefresh: true,
  });
}

export type RegistrationOptions = { emailDeliveryConfigured: boolean };

export function getRegistrationOptions() {
  return apiRequest<RegistrationOptions>("/auth/registration-options", { skipRefresh: true });
}

/** Signs the person in, asks for two-step sign-in, or says an administrator still needs to approve them. */
export function verifyEmail(email: string, code: string) {
  return apiRequest<{ user: SessionUser } | { pendingApproval: true } | { twoFactorRequired: true; challenge: string }>("/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ email, code }),
    skipRefresh: true,
  });
}

export function resendVerification(email: string) {
  return apiRequest<{ resendAvailableInSeconds: number; expiresInMinutes: number }>("/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify({ email }),
    skipRefresh: true,
  });
}

/** By email address or ID. */
export function requestPasswordReset(identifier: string) {
  return apiRequest<{ sent: true }>("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ identifier }),
    skipRefresh: true,
  });
}

export function resetPassword(token: string, password: string) {
  return apiRequest<{ success: true; role: ApiRole }>("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, password }),
    skipRefresh: true,
  });
}

export function previewInvitation(token: string) {
  return apiRequest<InvitationPreview>(`/auth/invitations/${encodeURIComponent(token)}`, {
    skipRefresh: true,
  });
}

export function acceptInvitation(payload: {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
}) {
  return apiRequest<{ user: SessionUser }>("/auth/accept-invitation", {
    method: "POST",
    body: JSON.stringify(payload),
    skipRefresh: true,
  });
}

export function bootstrapOrganization(payload: {
  organizationName: string;
  organizationSlug: string;
  email: string;
  password: string;
  bootstrapToken: string;
}) {
  return apiRequest<{ user: SessionUser }>("/auth/register-organization", {
    method: "POST",
    body: JSON.stringify(payload),
    skipRefresh: true,
  });
}

/** Returns null when there is no valid session. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await apiRequest<CurrentUser>("/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function logout(): Promise<void> {
  try {
    await send("/auth/logout", { method: "POST", skipRefresh: true });
  } catch {
    // The server clears cookies when reachable; the UI signs out regardless.
  }
}

/* ---------- Public website ---------- */

export type ContactMessage = { name: string; email: string; subject: string; message: string; /** Hidden spam trap. */ website?: string };

export function submitContactMessage(payload: ContactMessage) {
  return apiRequest<{ received: true }>("/contact", {
    method: "POST",
    body: JSON.stringify(payload),
    skipRefresh: true,
  });
}

/* ---------- Patients ---------- */

/** Must match PATIENT_PAGE_SIZE in the API's patient service. */
const PATIENT_PAGE_SIZE = 500;

/** Every patient the user may see, read page by page. */
export async function listPatientsFromApi(): Promise<ApiPatientRecord[]> {
  const patients: ApiPatientRecord[] = [];
  for (;;) {
    const after = patients.at(-1)?.id;
    const page = await apiRequest<ApiPatientRecord[]>(after ? `/patients?after=${encodeURIComponent(after)}` : "/patients");
    patients.push(...page);
    if (page.length < PATIENT_PAGE_SIZE) return patients;
  }
}

export function getPatientFromApi(id: string): Promise<ApiPatientRecord> {
  return apiRequest<ApiPatientRecord>(`/patients/${encodeURIComponent(id)}`);
}

export function createPatientInApi(payload: PatientPayload): Promise<ApiPatientRecord> {
  return apiRequest<ApiPatientRecord>("/patients", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updatePatientInApi(
  id: string,
  payload: Partial<PatientPayload>,
): Promise<ApiPatientRecord> {
  return apiRequest<ApiPatientRecord>(`/patients/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/* ---------- Notifications ---------- */

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export function listNotifications(limit = 15): Promise<AppNotification[]> {
  return apiRequest<AppNotification[]>(`/notifications?limit=${limit}`);
}

export function getUnreadNotificationCount(): Promise<{ count: number }> {
  return apiRequest<{ count: number }>("/notifications/unread-count");
}

export function markNotificationRead(id: string): Promise<{ success: boolean }> {
  return apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return apiRequest("/notifications/read-all", { method: "POST" });
}

/* ---------- Search ---------- */

export type SearchResults = {
  patients: Array<{
    id: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string | null;
    status: string;
  }>;
  providers: Array<{ id: string; fullName: string; specialty: string }>;
};

export function searchRecords(query: string, signal?: AbortSignal): Promise<SearchResults> {
  return apiRequest<SearchResults>(`/search?q=${encodeURIComponent(query)}`, { signal });
}

/* ---------- My account ---------- */

export type EligibilityStatus =
  | "NOT_CHECKED"
  | "PENDING"
  | "VERIFIED_ACTIVE"
  | "INACTIVE"
  | "INFORMATION_REQUIRED"
  | "FAILED"
  | "MANUAL_REVIEW";

export type LicenseVerification = "NOT_VERIFIED" | "PENDING" | "VERIFIED" | "EXPIRED" | "FAILED";

export type MyProfile = {
  account: {
    id: string;
    email: string;
    role: ApiRole;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    jobTitle: string | null;
    avatarUrl: string | null;
    emailVerifiedAt: string | null;
    lastLoginAt: string | null;
    passwordChangedAt: string | null;
    createdAt: string;
    organization: { name: string; slug: string; timezone: string };
  };
  permissions: string[];
  patient: null | {
    id: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string | null;
    sex: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    emergencyContactName: string | null;
    emergencyContactRelationship: string | null;
    emergencyContactPhone: string | null;
    allergies: string | null;
    medications: string | null;
    medicalHistory: string | null;
    policies: Array<{
      id: string;
      payerName: string;
      planName: string | null;
      memberId: string | null;
      groupNumber: string | null;
      policyHolder: string | null;
      relationship: string | null;
      effectiveFrom: string | null;
      effectiveTo: string | null;
      isPrimary: boolean;
      eligibilityStatus: EligibilityStatus;
      eligibilityChecks: Array<{ checkedAt: string; status: EligibilityStatus; source: string }>;
    }>;
  };
  provider: null | {
    id: string;
    fullName: string;
    npi: string | null;
    specialty: string;
    qualifications: string | null;
    licenseNumber: string | null;
    licenseState: string | null;
    licenseVerification: LicenseVerification;
    availability: string;
  };
};

export type ProfilePatch = {
  firstName?: string;
  lastName?: string;
  phone?: string;
  jobTitle?: string;
  patient?: Partial<Record<
    | "phone" | "address" | "city" | "region" | "postalCode"
    | "emergencyContactName" | "emergencyContactRelationship" | "emergencyContactPhone",
    string
  >>;
  provider?: Partial<Record<"specialty" | "qualifications" | "licenseNumber" | "licenseState", string>>;
};

export type ActiveSession = {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  current: boolean;
};

export function getMyProfile(): Promise<MyProfile> {
  return apiRequest<MyProfile>("/me/profile");
}

export function updateMyProfile(patch: ProfilePatch): Promise<MyProfile> {
  return apiRequest<MyProfile>("/me/profile", { method: "PATCH", body: JSON.stringify(patch) });
}

export function uploadAvatar(file: File): Promise<{ avatarUrl: string }> {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<{ avatarUrl: string }>("/me/avatar", { method: "POST", body: form });
}

export function removeAvatar(): Promise<{ avatarUrl: null }> {
  return apiRequest<{ avatarUrl: null }>("/me/avatar", { method: "DELETE" });
}

export function changePassword(currentPassword: string, newPassword: string) {
  return apiRequest<{ success: boolean; otherSessionsRevoked: number }>("/me/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function listMySessions(): Promise<ActiveSession[]> {
  return apiRequest<ActiveSession[]>("/me/sessions");
}

export function revokeMySession(id: string): Promise<{ success: boolean; current: boolean }> {
  return apiRequest(`/me/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function revokeOtherSessions(): Promise<{ revoked: number }> {
  return apiRequest("/me/sessions/revoke-others", { method: "POST" });
}

export function updatePreferences(patch: PreferencesPatch): Promise<Preferences> {
  return apiRequest<Preferences>("/me/preferences", { method: "PATCH", body: JSON.stringify(patch) });
}

/* ---------- Organization ---------- */

export type OrganizationSettings = {
  id: string;
  name: string;
  slug: string;
  status: string;
  timezone: string;
  allowPatientSelfRegistration: boolean;
  /** Staff must use two-step sign-in. */
  requireTwoFactor: boolean;
  reviewRequestsEnabled?: boolean;
  publicReviewUrl?: string | null;
  contactEmail: string | null;
  phone: string | null;
  streetAddress: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  currency: string;
  claimPrefix: string;
  billingNpi: string | null;
  /** Billing taxonomy code, e.g. 207Q00000X. */
  billingTaxonomyCode?: string | null;
  taxId: string | null;
  /** People type this, or the hospital email, on the sign-up form. */
  joinCode?: string | null;
  hospitalEmail?: string | null;
  /** The hospital's WhatsApp number (+92...), for sharing IDs and QR codes. */
  whatsappNumber?: string | null;
  /** How many days a new staff ID works. */
  idExpiryDays?: number;
  /** Also email administrators about each new sign-up. */
  emailNewSignUps?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationPatch = Partial<
  Omit<OrganizationSettings, "id" | "slug" | "status" | "joinCode" | "hospitalEmail" | "createdAt" | "updatedAt"> & { hospitalEmail: string }
>;
/** A new hospital code. The old one stops working at once. */
export const regenerateJoinCode = () => apiRequest<{ joinCode: string }>("/organization/join-code", { method: "POST" });

/** How many rupees one US dollar is worth. Null shows only the hospital's own currency. */
export type ExchangeRate = { currency: string; pkrPerUsd: string | null; pkrRateAt: string | null; pkrRateSource: string | null };
export const setExchangeRate = (pkrPerUsd: number | null) =>
  apiRequest<ExchangeRate>("/organization/exchange-rate", { method: "PUT", body: JSON.stringify({ pkrPerUsd }) });
export const refreshExchangeRate = () => apiRequest<ExchangeRate>("/organization/exchange-rate/refresh", { method: "POST" });

export function getOrganization(): Promise<OrganizationSettings> {
  return apiRequest<OrganizationSettings>("/organization");
}

export function updateOrganization(patch: OrganizationPatch): Promise<OrganizationSettings> {
  return apiRequest<OrganizationSettings>("/organization", { method: "PATCH", body: JSON.stringify(patch) });
}

/* ---------- Providers ---------- */

/** visitTypes: availability tag limiting this window to those visit types (absent = any). */
export type TimeWindow = { start: string; end: string; visitTypes?: VisitType[] };
export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
export type WeeklySchedule = Record<Weekday, TimeWindow[]>;
export type DateOverride = { unavailable: true } | { unavailable: false; slots: TimeWindow[] };
export type ProviderAvailability = "AVAILABLE" | "UNAVAILABLE" | "ON_LEAVE";

export type Provider = {
  id: string;
  fullName: string;
  specialty: string;
  npi: string | null;
  email: string | null;
  phone: string | null;
  availability: ProviderAvailability;
  defaultVisitMinutes: number;
  location: string | null;
  qualifications: string | null;
  licenseNumber: string | null;
  licenseState: string | null;
  licenseVerification: LicenseVerification;
  licenseVerifiedAt: string | null;
  weeklySchedule: WeeklySchedule;
  dateOverrides: Record<string, DateOverride>;
  /** A supervising provider who must co-sign this provider's notes. */
  supervisorProviderId?: string | null;
  taxonomyCode?: string | null;
  createdAt: string;
  updatedAt: string;
  user: { id: string; email: string; firstName: string | null; lastName: string | null; status: string } | null;
};

export type ProviderInput = Partial<{
  fullName: string;
  specialty: string;
  npi: string;
  email: string;
  phone: string;
  availability: ProviderAvailability;
  defaultVisitMinutes: number;
  location: string;
  qualifications: string;
  licenseNumber: string;
  licenseState: string;
  /** "" clears the supervisor. */
  supervisorProviderId: string;
  taxonomyCode: string;
}>;

export type BookableProvider = { id: string; fullName: string; specialty: string; defaultVisitMinutes: number; location: string | null };

export type Availability = {
  date: string;
  timeZone: string;
  windows: TimeWindow[];
  slots: Array<{ startsAt: string; endsAt: string; time: string }>;
  unavailableReason: string | null;
  /** Slot length used, including add-ons. */
  minutes?: number | null;
};

export const listProviders = () => apiRequest<Provider[]>("/providers");
export const listBookableProviders = () => apiRequest<BookableProvider[]>("/providers/bookable");
export const createProvider = (input: ProviderInput) =>
  apiRequest<Provider>("/providers", { method: "POST", body: JSON.stringify(input) });
export const updateProvider = (id: string, input: ProviderInput) =>
  apiRequest<Provider>(`/providers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const updateProviderSchedule = (
  id: string,
  input: { weeklySchedule?: WeeklySchedule; dateOverrides?: Record<string, DateOverride> },
) => apiRequest<Provider>(`/providers/${encodeURIComponent(id)}/schedule`, { method: "PUT", body: JSON.stringify(input) });
export const linkProviderUser = (id: string, userId: string | null) =>
  apiRequest<Provider>(`/providers/${encodeURIComponent(id)}/user`, { method: "PUT", body: JSON.stringify({ userId }) });
export const setProviderLicenseVerification = (id: string, status: LicenseVerification) =>
  apiRequest<Provider>(`/providers/${encodeURIComponent(id)}/license-verification`, { method: "PUT", body: JSON.stringify({ status }) });
export const getProviderAvailability = (id: string, date: string, options: { visitType?: string; extraMinutes?: number } = {}) =>
  apiRequest<Availability>(
    `/providers/${encodeURIComponent(id)}/availability?date=${date}${options.visitType ? `&visitType=${options.visitType}` : ""}${options.extraMinutes ? `&extraMinutes=${options.extraMinutes}` : ""}`,
  );

/* ---------- Appointments ---------- */

export type AppointmentStatus =
  | "SCHEDULED"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export type VisitType = "NEW_PATIENT" | "FOLLOW_UP" | "ANNUAL_WELLNESS" | "SICK_VISIT" | "PROCEDURE" | "TELEHEALTH";

export type Appointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  visitType: VisitType;
  reason: string | null;
  status: AppointmentStatus;
  location: string | null;
  bookedVia: "STAFF" | "PORTAL";
  confirmedAt: string | null;
  checkedInAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  /** Desk sale for a no-show or late-cancellation fee, when one was charged. */
  feeSaleId?: string | null;
  createdAt: string;
  /** Unique appointment ID, e.g. APT-SHIFA-DR-ALI-PAT-AHMED-20261202-001. */
  code: string | null;
  /** Only when appointments are listed or opened, not right after a change. */
  consultationFee?: { saleId: string; total: string; owed: string; status: string } | null;
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null; phone?: string | null; hasPortalAccount?: boolean };
  provider: { id: string; fullName: string; specialty: string };
  allowedTransitions: AppointmentStatus[];
  canReschedule: boolean;
  locationId?: string | null;
  roomId?: string | null;
  equipmentIds?: string[];
  seriesId?: string | null;
  addOns?: Array<{ id: string; name: string; minutes: number; price: string | null }>;
};

export type AppointmentInput = {
  addOnIds?: string[];
  locationId?: string | null;
  roomId?: string | null;
  equipmentIds?: string[];
  patientId?: string;
  providerId: string;
  startsAt: string;
  endsAt?: string;
  visitType: VisitType;
  reason?: string;
  location?: string;
  overrideWorkingHours?: boolean;
};

export function listAppointments(query: { from?: string; to?: string; providerId?: string; patientId?: string; status?: AppointmentStatus[] } = {}) {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.providerId) params.set("providerId", query.providerId);
  if (query.patientId) params.set("patientId", query.patientId);
  if (query.status?.length) params.set("status", query.status.join(","));
  const search = params.toString();
  return apiRequest<Appointment[]>(`/appointments${search ? `?${search}` : ""}`);
}

export const createAppointment = (input: AppointmentInput) =>
  apiRequest<Appointment>("/appointments", { method: "POST", body: JSON.stringify(input) });
export const updateAppointment = (id: string, input: Partial<AppointmentInput>) =>
  apiRequest<Appointment>(`/appointments/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const changeAppointmentStatus = (id: string, status: AppointmentStatus, reason?: string, waiveFee?: boolean) =>
  apiRequest<Appointment>(`/appointments/${encodeURIComponent(id)}/status`, { method: "POST", body: JSON.stringify({ status, reason, waiveFee }) });

/* ---------- Encounters, coding & follow-ups ---------- */

export type EncounterStatus = "OPEN" | "IN_PROGRESS" | "COMPLETED" | "SIGNED" | "AMENDED";
export type CodingStatus = "NOT_READY" | "READY_FOR_CODING" | "IN_REVIEW" | "QUERY_OPEN" | "CODED";
export type ProcedureSystem = "CPT" | "HCPCS";
export type EncounterCheck = { level: "error" | "warning"; message: string };
type NoteFields = { chiefComplaint: string | null; clinicalNote: string | null; assessment: string | null; plan: string | null };

export type EncounterSummary = {
  id: string;
  serviceAt: string;
  status: EncounterStatus;
  codingStatus: CodingStatus;
  chiefComplaint: string | null;
  appointmentId: string | null;
  signedAt: string | null;
  codedAt: string | null;
  updatedAt: string;
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null };
  provider: { id: string; fullName: string; isMine: boolean };
  diagnosisCount: number;
  procedureCount: number;
  openQueries: number;
};

export type EncounterDiagnosis = { sequence: number; code: string; display: string; description: string | null; source: string };
export type EncounterProcedure = {
  id: string;
  codeSystem: ProcedureSystem;
  code: string;
  description: string;
  units: number;
  modifiers: string[];
  diagnosisPointers: number[];
  source: string;
};

export type Encounter = NoteFields & {
  id: string;
  serviceAt: string;
  status: EncounterStatus;
  codingStatus: CodingStatus;
  signedAt: string | null;
  signedBy: string | null;
  codedAt: string | null;
  codedBy: string | null;
  /** Co-signature request, when the note needs or asked for one. */
  cosign: { cosigner: string | null; requestedAt: string | null; cosignedAt: string | null } | null;
  createdAt: string;
  updatedAt: string;
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null; sex: string | null; allergies?: string | null };
  provider: { id: string; fullName: string; specialty: string; npi: string | null };
  appointment: { id: string; startsAt: string; visitType: VisitType; reason: string | null; status: AppointmentStatus } | null;
  diagnoses: EncounterDiagnosis[];
  procedures: EncounterProcedure[];
  amendments: Array<{ id: string; reason: string; author: string | null; createdAt: string; previous: NoteFields }>;
  codingQueries: Array<{
    id: string;
    question: string;
    askedBy: string | null;
    createdAt: string;
    answer: string | null;
    answeredBy: string | null;
    answeredAt: string | null;
  }>;
  followUps: Array<{ id: string; dueDate: string; reason: string; status: FollowUpStatus }>;
  checks: EncounterCheck[];
  can: {
    editNote: boolean;
    editCodes: boolean;
    sign: boolean;
    amend: boolean;
    answerQueries: boolean;
    startCoding: boolean;
    askQuery: boolean;
    completeCoding: boolean;
    reopenCoding: boolean;
    addFollowUp: boolean;
    cosign?: boolean;
  };
};

export type DocumentationAttention = {
  undocumentedVisits: Array<{
    id: string;
    startsAt: string;
    status: AppointmentStatus;
    visitType: VisitType;
    patient: { id: string; firstName: string; lastName: string };
  }>;
  drafts: Array<{ id: string; serviceAt: string; chiefComplaint: string | null; late: boolean; patient: { id: string; firstName: string; lastName: string } }>;
  openQueries: Array<{
    id: string;
    question: string;
    createdAt: string;
    askedBy: { firstName: string | null; lastName: string | null };
    encounter: { id: string; serviceAt: string; patient: { firstName: string; lastName: string } };
  }>;
};

export type CodeSetSystem = "ICD10CM" | "HCPCS";
export type CodeMatch = { system: CodeSetSystem; code: string; display: string; description: string; billable: boolean; terminated: boolean };
export type CodingSummary = {
  counts: Record<CodingStatus, number>;
  codeSets: Array<{ system: string; version: string; codes: number }>;
};

export type DiagnosisInput = { code: string };
export type ProcedureInput = {
  codeSystem: ProcedureSystem;
  code: string;
  description?: string;
  units: number;
  modifiers: string[];
  diagnosisPointers: number[];
};

function queryString(values: Record<string, string | number | boolean | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || (Array.isArray(value) && !value.length)) continue;
    params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const search = params.toString();
  return search ? `?${search}` : "";
}

const encounterPath = (id: string) => `/encounters/${encodeURIComponent(id)}`;

export const listEncounters = (query: {
  after?: string;
  patientId?: string;
  status?: EncounterStatus[];
  codingStatus?: CodingStatus[];
  mine?: boolean;
  awaitingMyCosign?: boolean;
  limit?: number;
} = {}) => apiRequest<EncounterSummary[]>(`/encounters${queryString(query)}`);
export const getEncounter = (id: string) => apiRequest<Encounter>(encounterPath(id));
export const getDocumentationAttention = () => apiRequest<DocumentationAttention>("/encounters/attention");
export const getCodingSummary = () => apiRequest<CodingSummary>("/encounters/coding-summary");
export const startEncounter = (input: { appointmentId?: string; patientId?: string; serviceAt?: string }) =>
  apiRequest<Encounter>("/encounters", { method: "POST", body: JSON.stringify(input) });
export const updateEncounterNote = (id: string, note: Partial<NoteFields>) =>
  apiRequest<Encounter>(encounterPath(id), { method: "PATCH", body: JSON.stringify(note) });
export const setEncounterDiagnoses = (id: string, diagnoses: DiagnosisInput[]) =>
  apiRequest<Encounter>(`${encounterPath(id)}/diagnoses`, { method: "PUT", body: JSON.stringify({ diagnoses }) });
export const setEncounterProcedures = (id: string, procedures: ProcedureInput[]) =>
  apiRequest<Encounter>(`${encounterPath(id)}/procedures`, { method: "PUT", body: JSON.stringify({ procedures }) });
export const signEncounter = (id: string, cosignerId?: string) =>
  apiRequest<Encounter>(`${encounterPath(id)}/sign`, { method: "POST", body: JSON.stringify(cosignerId ? { cosignerId } : {}) });
export const cosignEncounter = (id: string) => apiRequest<Encounter>(`${encounterPath(id)}/cosign`, { method: "POST" });
export type Cosigners = { cosigners: Array<{ id: string; name: string; specialty: string | null }>; requiredCosigner: { id: string; name: string } | null };
export const getCosigners = () => apiRequest<Cosigners>("/encounters/cosigners");
export type PreviousNote = NoteFields & {
  id: string;
  serviceAt: string;
  provider: string;
  visitType: VisitType | null;
  diagnoses: Array<{ code: string; display: string; description: string }>;
};
export const getPreviousNotes = (id: string) => apiRequest<PreviousNote[]>(`${encounterPath(id)}/previous-notes`);
export const amendEncounter = (id: string, input: Partial<NoteFields> & { reason: string }) =>
  apiRequest<Encounter>(`${encounterPath(id)}/amend`, { method: "POST", body: JSON.stringify(input) });
export const startCoding = (id: string) => apiRequest<Encounter>(`${encounterPath(id)}/coding/start`, { method: "POST" });
export const askCodingQuery = (id: string, question: string) =>
  apiRequest<Encounter>(`${encounterPath(id)}/coding/queries`, { method: "POST", body: JSON.stringify({ question }) });
export const answerCodingQuery = (id: string, queryId: string, answer: string) =>
  apiRequest<Encounter>(`${encounterPath(id)}/coding/queries/${encodeURIComponent(queryId)}/answer`, {
    method: "POST",
    body: JSON.stringify({ answer }),
  });
export const completeCoding = (id: string) => apiRequest<Encounter>(`${encounterPath(id)}/coding/complete`, { method: "POST" });
export const reopenCoding = (id: string) => apiRequest<Encounter>(`${encounterPath(id)}/coding/reopen`, { method: "POST" });
export const searchCodes = (system: CodeSetSystem, q: string, signal?: AbortSignal) =>
  apiRequest<CodeMatch[]>(`/code-sets/search${queryString({ system, q, limit: 15 })}`, { signal });

export type FollowUpStatus = "OPEN" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
export type FollowUp = {
  id: string;
  dueDate: string;
  reason: string;
  status: FollowUpStatus;
  overdue: boolean;
  closedAt: string | null;
  createdAt: string;
  encounterId: string | null;
  patient: { id: string; firstName: string; lastName: string; phone: string | null };
  provider: { id: string; fullName: string };
  appointment: { id: string; startsAt: string; status: AppointmentStatus } | null;
  requestedBy: string;
};

export const listFollowUps = (query: { status?: FollowUpStatus[]; patientId?: string } = {}) =>
  apiRequest<FollowUp[]>(`/follow-ups${queryString(query)}`);
export const createFollowUp = (input: { encounterId?: string; patientId?: string; providerId?: string; dueDate: string; reason: string }) =>
  apiRequest<FollowUp>("/follow-ups", { method: "POST", body: JSON.stringify(input) });
export const updateFollowUp = (id: string, status: FollowUpStatus, appointmentId?: string) =>
  apiRequest<FollowUp>(`/follow-ups/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status, appointmentId }) });

/* ---------- Billing: configuration, claims, payments, denials, A/R ---------- */

/** Money arrives as exact two-decimal strings ("150.00"); format for display only. */
export type MoneyString = string;

export type PayerType = "COMMERCIAL" | "MEDICARE" | "MEDICAID" | "OTHER_GOVERNMENT" | "WORKERS_COMP" | "OTHER";
export type Payer = {
  id: string;
  name: string;
  type: PayerType;
  payerCode: string | null;
  phone: string | null;
  claimsAddress: string | null;
  timelyFilingDays: number;
  active: boolean;
  policyCount: number;
  claimCount: number;
};
export type PayerInput = Partial<Pick<Payer, "name" | "type" | "timelyFilingDays" | "active">> & {
  payerCode?: string;
  phone?: string;
  claimsAddress?: string;
};

export type FeeScheduleItem = { id: string; codeSystem: ProcedureSystem; code: string; description: string; amount: MoneyString; active: boolean };

export const listPayers = () => apiRequest<Payer[]>("/payers");
export const createPayer = (input: PayerInput) => apiRequest<Payer>("/payers", { method: "POST", body: JSON.stringify(input) });
export const updatePayer = (id: string, input: PayerInput) =>
  apiRequest<Payer>(`/payers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const listFeeSchedule = () => apiRequest<FeeScheduleItem[]>("/fee-schedule");
export const createFee = (input: { codeSystem: ProcedureSystem; code: string; description: string; amount: number }) =>
  apiRequest<FeeScheduleItem>("/fee-schedule", { method: "POST", body: JSON.stringify(input) });
export const updateFee = (id: string, input: { description?: string; amount?: number; active?: boolean }) =>
  apiRequest<FeeScheduleItem>(`/fee-schedule/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });

export type ClaimStatus =
  | "DRAFT"
  | "VALIDATION_FAILED"
  | "READY_FOR_REVIEW"
  | "APPROVED"
  | "SUBMITTED"
  | "ACKNOWLEDGED"
  | "REJECTED"
  | "IN_ADJUDICATION"
  | "DENIED"
  | "PARTIALLY_PAID"
  | "PAID"
  | "CORRECTED"
  | "CLOSED";
export type ClaimIssue = { level: "error" | "warning"; field: string; message: string };
export type PayerResponseType = "ACKNOWLEDGED" | "IN_ADJUDICATION" | "REJECTED" | "DENIED";

export type ChargeQueueItem = {
  encounterId: string;
  serviceAt: string;
  codedAt: string | null;
  patient: { id: string; firstName: string; lastName: string };
  provider: { id: string; fullName: string };
  policies: Array<{ id: string; payerName: string; memberId: string | null; isPrimary: boolean; payerId: string | null; linkedPayerName: string | null }>;
  procedureCount: number;
  estimatedCharges: MoneyString;
  missingFees: string[];
};

export type ClaimSummary = {
  id: string;
  claimNumber: string;
  status: ClaimStatus;
  serviceDate: string;
  payerName: string;
  billedAmount: MoneyString;
  paid: MoneyString;
  insuranceBalance: MoneyString;
  submittedAt: string | null;
  updatedAt: string;
  errorCount: number;
  warningCount: number;
  patient: { id: string; firstName: string; lastName: string };
  provider: { fullName: string };
  assignedTo: { id: string; name: string | null } | null;
  /** Null once the claim has been submitted. */
  readiness: ClaimReadiness | null;
};

export type ReadinessBand = "READY" | "REVIEW" | "AT_RISK" | "NOT_READY";
/** Checklist score for unsubmitted claims; every lost point has a reason. Not a payment prediction. */
export type ClaimReadiness = {
  score: number;
  band: ReadinessBand;
  factors: Array<{ key: string; label: string; impact: number; detail: string }>;
};

export type ClaimDenial = {
  id: string;
  reasonCode: string | null;
  groupCode: string | null;
  payerReason: string;
  deniedAmount: MoneyString | null;
  appealStatus: AppealStatus;
  appealDueAt: string | null;
  resolvedAt: string | null;
  assignedTo: { id: string; name: string | null } | null;
  createdAt: string;
};

export type ClaimType = "PROFESSIONAL" | "INSTITUTIONAL";

/** UB-04 / 837I fields for facility claims (rural health clinics, FQHCs, hospital outpatient). */
export type InstitutionalDetails = {
  /** Type of bill digits 2-3, e.g. 13 hospital outpatient, 71 rural health clinic. */
  facilityCode: string;
  statementFrom: string;
  statementTo: string;
  admissionDate: string | null;
  admissionHour: string | null;
  dischargeHour: string | null;
  admissionType: string | null;
  admissionSource: string | null;
  patientStatus: string;
  admittingDiagnosis: string | null;
  reasonForVisit: string[];
  conditionCodes: string[];
  occurrenceCodes: Array<{ code: string; date: string }>;
  valueCodes: Array<{ code: string; amount: string }>;
  operatingProvider: { name: string; npi: string } | null;
  /* Inpatient details. Missing on claims saved before these were added. */
  drg?: string | null;
  /** ICD-10-PCS, principal procedure first. */
  procedures?: Array<{ code: string; date: string }>;
  occurrenceSpans?: Array<{ code: string; from: string; to: string }>;
  /** Present on admission (Y, N, U or W), by ICD-10-CM code without the dot. */
  presentOnAdmission?: Record<string, "Y" | "N" | "U" | "W">;
};
export type InstitutionalInput = Omit<InstitutionalDetails, "valueCodes"> & { valueCodes: Array<{ code: string; amount: number }> };

export type Claim = {
  id: string;
  claimNumber: string;
  status: ClaimStatus;
  serviceDate: string;
  payerName: string;
  payer: { id: string; name: string; payerCode: string | null } | null;
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null };
  provider: { id: string; fullName: string; npi: string | null };
  encounterId: string | null;
  policy: { id: string; memberId: string | null; payerName: string } | null;
  diagnoses: Array<{ sequence: number; code: string; display: string }>;
  lines: Array<{
    id: string;
    lineNumber: number;
    codeSystem: string;
    code: string;
    description: string;
    units: number;
    modifiers: string[];
    placeOfService: string | null;
    chargeAmount: MoneyString;
    diagnosisCodes: string[];
    /** Drug lines: NDC shown 5-4-2, with unit (UN, ML, GR, F2, ME) and quantity. */
    ndc: { code: string; unit: string; quantity: number | null } | null;
    /** Institutional claims: 4-digit revenue code. */
    revenueCode: string | null;
  }>;
  claimType: ClaimType;
  /** UB-04 details; kept when a claim is switched back to professional. */
  institutional:
    | (InstitutionalDetails & {
        typeOfBill: string;
        inpatient: boolean;
        labels: { facility: string | null; admissionType: string | null; admissionSource: string | null; patientStatus: string | null };
      })
    | null;
  billedAmount: MoneyString;
  financials: {
    payerPaid: MoneyString;
    adjustments: MoneyString;
    patientResponsibility: MoneyString;
    patientPaid: MoneyString;
    refunded: MoneyString;
    insuranceBalance: MoneyString;
    patientBalance: MoneyString;
  };
  refunds: Array<{ id: string; amount: MoneyString; reason: string; method: string; reference: string | null; status: "ISSUED" | "VOID"; issuedAt: string }>;
  issues: ClaimIssue[];
  validatedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  submissionMethod: string | null;
  submittedAt: string | null;
  externalReference: string | null;
  closedReason: string | null;
  assignedTo: { id: string; name: string | null } | null;
  readiness: ClaimReadiness | null;
  events: Array<{
    id: string;
    fromStatus: ClaimStatus | null;
    toStatus: ClaimStatus;
    source: string;
    externalReference: string | null;
    details: Record<string, unknown>;
    by: string | null;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    paymentId: string;
    reference: string;
    source: "PAYER" | "PATIENT";
    status: PaymentStatus;
    paymentDate: string;
    payerName: string;
    amount: MoneyString;
    adjustment: MoneyString;
    adjustmentGroup: string | null;
    adjustmentReason: string | null;
    patientResponsibility: MoneyString;
  }>;
  denials: ClaimDenial[];
  electronicSubmission: { available: boolean; reason: string };
  /** PRIMARY, SECONDARY or TERTIARY payer in coordination of benefits. */
  payerSequence: PayerSequence;
  priorAuthNumber: string | null;
  /** Box 17: DN referring, DK ordering, DQ supervising. */
  referringProvider: { name: string; npi: string | null; qualifier: string } | null;
  priorPayerPaid: MoneyString;
  transferredToSecondary: MoneyString;
  primaryClaim: { id: string; claimNumber: string; payerName: string; payerSequence: PayerSequence } | null;
  followingClaims: Array<{ id: string; claimNumber: string; payerName: string; payerSequence: PayerSequence; status: ClaimStatus }>;
  attachments: ClaimAttachment[];
  can: {
    editLines: boolean;
    validate: boolean;
    approve: boolean;
    recordSubmission: boolean;
    recordResponse: PayerResponseType[];
    correct: boolean;
    close: boolean;
    editPriorAuth: boolean;
    attach: boolean;
    createSecondary: boolean;
  };
};

export type PayerSequence = "PRIMARY" | "SECONDARY" | "TERTIARY";

export type ClaimAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  reportType: string;
  description: string | null;
  createdAt: string;
};

const claimPath = (id: string) => `/claims/${encodeURIComponent(id)}`;

export const getChargeQueue = () => apiRequest<ChargeQueueItem[]>("/claims/charge-queue");
export const listClaims = (query: { status?: ClaimStatus[]; q?: string; patientId?: string; assignee?: string; limit?: number; after?: string } = {}) =>
  apiRequest<ClaimSummary[]>(`/claims${queryString(query)}`);
export const getClaim = (id: string) => apiRequest<Claim>(claimPath(id));
export const listClaimAssignees = () => apiRequest<Array<{ id: string; firstName: string | null; lastName: string | null; role: ApiRole }>>("/claims/assignees");
/** An empty id clears the assignment. */
export const assignClaim = (id: string, assignedToId: string) =>
  apiRequest<Claim>(`${claimPath(id)}/assignee`, { method: "PATCH", body: JSON.stringify({ assignedToId }) });
export const createClaim = (input: { encounterId: string; insurancePolicyId?: string; payerId?: string }) =>
  apiRequest<Claim>("/claims", { method: "POST", body: JSON.stringify(input) });
export const updateClaimLines = (
  id: string,
  lines: Array<{
    id: string;
    chargeAmount: number;
    units: number;
    modifiers: string[];
    placeOfService?: string;
    /** "" clears the NDC. */
    ndcCode?: string;
    ndcUnit?: string;
    ndcQuantity?: number;
    /** Institutional claims; "" clears it. */
    revenueCode?: string;
  }>,
) => apiRequest<Claim>(`${claimPath(id)}/lines`, { method: "PUT", body: JSON.stringify({ lines }) });
export const validateClaim = (id: string) => apiRequest<Claim>(`${claimPath(id)}/validate`, { method: "POST" });
export const approveClaim = (id: string) => apiRequest<Claim>(`${claimPath(id)}/approve`, { method: "POST" });
export const recordClaimSubmission = (id: string, input: { channel: "PAYER_PORTAL" | "PAPER" | "OTHER"; submittedOn: string; reference?: string; note?: string }) =>
  apiRequest<Claim>(`${claimPath(id)}/submission`, { method: "POST", body: JSON.stringify(input) });
export const recordClaimResponse = (
  id: string,
  input: {
    type: PayerResponseType;
    receivedOn: string;
    source: string;
    payerClaimNumber?: string;
    reason?: string;
    reasonCode?: string;
    groupCode?: string;
    deniedAmount?: number;
    appealDueOn?: string;
  },
) => apiRequest<Claim>(`${claimPath(id)}/responses`, { method: "POST", body: JSON.stringify(input) });
export const correctClaim = (id: string) => apiRequest<Claim>(`${claimPath(id)}/correct`, { method: "POST" });
export const closeClaim = (id: string, reason: string) =>
  apiRequest<Claim>(`${claimPath(id)}/close`, { method: "POST", body: JSON.stringify({ reason }) });

export type PaymentStatus = "RECEIVED" | "POSTED" | "RECONCILED" | "EXCEPTION" | "REVERSED";
/** Built-in methods, plus GIFT_CARD and the practice's own methods for patient payments. */
export type BuiltInPaymentMethod = "EFT" | "CHECK" | "VIRTUAL_CARD" | "CARD" | "CASH" | "OTHER";
export type PaymentMethod = BuiltInPaymentMethod | "GIFT_CARD" | (string & {});
export type PaymentSummary = {
  id: string;
  reference: string;
  source: "PAYER" | "PATIENT";
  payerName: string;
  paymentDate: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: MoneyString;
  applied: MoneyString;
  unapplied: MoneyString;
  claimCount: number;
  createdAt: string;
};
export type AllocationInput = {
  claimId: string;
  amount: number;
  adjustment?: number;
  adjustmentGroup?: string;
  adjustmentReason?: string;
  patientResponsibility?: number;
};
export type Payment = Omit<PaymentSummary, "claimCount"> & {
  payer: { id: string; name: string } | null;
  patient: { id: string; firstName: string; lastName: string } | null;
  notes: string | null;
  postedAt: string | null;
  postedBy: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  reconciledAt: string | null;
  depositReference: string | null;
  allocations: Array<{
    id: string;
    claimId: string;
    claimNumber: string;
    claimStatus: ClaimStatus;
    patient: { firstName: string; lastName: string };
    amount: MoneyString;
    adjustment: MoneyString;
    adjustmentGroup: string | null;
    adjustmentReason: string | null;
    patientResponsibility: MoneyString;
  }>;
  can: { allocate: boolean; post: boolean; reverse: boolean; reconcile: boolean };
};
export type ClaimOption = {
  id: string;
  claimNumber: string;
  status: ClaimStatus;
  serviceDate: string;
  patient: { firstName: string; lastName: string };
  billedAmount: MoneyString;
  insuranceBalance: MoneyString;
  patientBalance: MoneyString;
};

const paymentPath = (id: string) => `/payments/${encodeURIComponent(id)}`;

export const listPayments = (query: { status?: "RECEIVED" | "POSTED" | "REVERSED"; source?: "PAYER" | "PATIENT"; after?: string } = {}) =>
  apiRequest<PaymentSummary[]>(`/payments${queryString(query)}`);
export const getPayment = (id: string) => apiRequest<Payment>(paymentPath(id));
export const getPaymentClaimOptions = (id: string) => apiRequest<ClaimOption[]>(`${paymentPath(id)}/claim-options`);
export const createPayment = (input: {
  source: "PAYER" | "PATIENT";
  payerId?: string;
  patientId?: string;
  reference: string;
  paymentDate: string;
  method: PaymentMethod;
  /** When method is GIFT_CARD. */
  giftCardCode?: string;
  amount: number;
  notes?: string;
}) => apiRequest<Payment>("/payments", { method: "POST", body: JSON.stringify(input) });
export const setPaymentAllocations = (id: string, allocations: AllocationInput[]) =>
  apiRequest<Payment>(`${paymentPath(id)}/allocations`, { method: "PUT", body: JSON.stringify({ allocations }) });
export const postPayment = (id: string) => apiRequest<Payment>(`${paymentPath(id)}/post`, { method: "POST" });
export const reversePayment = (id: string, reason: string) =>
  apiRequest<Payment>(`${paymentPath(id)}/reverse`, { method: "POST", body: JSON.stringify({ reason }) });

export type AppealStatus = "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED" | "WON" | "PARTIALLY_WON" | "LOST" | "WRITTEN_OFF";
export type DenialCategory = "ELIGIBILITY" | "AUTHORIZATION" | "CODING" | "MEDICAL_NECESSITY" | "MISSING_INFO" | "TIMELY_FILING" | "DUPLICATE" | "BUNDLING" | "OTHER";
export type Denial = ClaimDenial & {
  category: DenialCategory;
  categoryLabel: string;
  /** MANUAL (set by hand), ORGANIZATION or BUILT_IN (from the reason code), or UNMAPPED. */
  categorySource: "MANUAL" | "ORGANIZATION" | "BUILT_IN" | "UNMAPPED";
  /** Short description of the reason code (the practice's wording, or MedSync's). */
  reasonLabel: string | null;
  recoveredAmount: MoneyString | null;
  notes: string | null;
  appealSubmittedAt: string | null;
  claim: {
    id: string;
    claimNumber: string;
    status: ClaimStatus;
    payerName: string;
    serviceDate: string;
    billedAmount: MoneyString;
    patient: { id: string; firstName: string; lastName: string };
  };
};
export type DenialList = { denials: Denial[]; byReason: Array<{ reasonCode: string | null; count: number; amount: MoneyString }> };

export const listDenials = (state: "open" | "resolved" | "all" = "open", after?: string) => apiRequest<DenialList>(`/denials${queryString({ state, after })}`);
export const listDenialAssignees = () =>
  apiRequest<Array<{ id: string; firstName: string | null; lastName: string | null; role: ApiRole }>>("/denials/assignees");
export const updateDenial = (
  id: string,
  input: { appealStatus?: AppealStatus; assignedToId?: string; appealDueOn?: string; notes?: string; category?: DenialCategory | ""; recoveredAmount?: number },
) => apiRequest<Denial>(`/denials/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });

export type DenialReasonCode = { code: string; category: DenialCategory; label: string; customized: boolean; builtIn: { category: DenialCategory; label: string } | null };
export const listDenialReasonCodes = () => apiRequest<DenialReasonCode[]>("/denials/reason-codes");
export const saveDenialReasonCode = (code: string, input: { category: DenialCategory; label: string }) =>
  apiRequest<DenialReasonCode[]>(`/denials/reason-codes/${encodeURIComponent(code)}`, { method: "PUT", body: JSON.stringify(input) });
export const resetDenialReasonCode = (code: string) =>
  apiRequest<DenialReasonCode[]>(`/denials/reason-codes/${encodeURIComponent(code)}`, { method: "DELETE" });

/** Grouped denial rate: claims submitted in the period and how many drew a denial. */
export type DenialRateRow = { key: string; submitted: number; denied: number; rate: number | null };
export type DenialInsights = {
  period: { from: string; to: string };
  claims: { submitted: number; denied: number; rate: number | null };
  denials: { count: number; amount: MoneyString };
  openAtRisk: { count: number; amount: MoneyString; appealsOverdue: number };
  byCategory: Array<{ category: DenialCategory; label: string; count: number; amount: MoneyString }>;
  topReasons: Array<{ code: string; label: string | null; category: DenialCategory; categoryLabel: string; count: number; amount: MoneyString }>;
  byPayer: DenialRateRow[];
  byServiceCode: DenialRateRow[];
  byProvider: DenialRateRow[];
  trend: Array<{ month: string; submitted: number; denied: number; rate: number | null }>;
  appeals: { decided: number; won: number; partlyWon: number; lost: number; successRate: number | null; recovered: MoneyString; writtenOff: MoneyString };
  averageDaysToResolve: number | null;
};
export const getDenialInsights = (from: string, to: string) => apiRequest<DenialInsights>(`/denials/insights${queryString({ from, to })}`);

export type AgingBucket = { key: "0-30" | "31-60" | "61-90" | "91-120" | "120+"; amount: MoneyString };
export type Receivables = {
  asOf: string;
  insurance: {
    total: MoneyString;
    buckets: AgingBucket[];
    byPayer: Array<{ payerName: string; claims: number; total: MoneyString; buckets: AgingBucket[] }>;
    claims: Array<{
      id: string;
      claimNumber: string;
      status: ClaimStatus;
      serviceDate: string;
      submittedAt: string | null;
      payerName: string;
      patient: { id: string; firstName: string; lastName: string };
      billed: MoneyString;
      paid: MoneyString;
      balance: MoneyString;
      ageDays: number;
      bucket: AgingBucket["key"];
      assignedToId: string | null;
    }>;
  };
  patient: {
    total: MoneyString;
    claims: Array<{
      id: string;
      claimNumber: string;
      serviceDate: string;
      patient: { id: string; firstName: string; lastName: string };
      patientResponsibility: MoneyString;
      patientPaid: MoneyString;
      balance: MoneyString;
    }>;
  };
};
export const getReceivables = () => apiRequest<Receivables>("/receivables");

/* ---------- Patient statements, refunds, reconciliation, reports, portal ---------- */

export type StatementItem = {
  claimId: string;
  claimNumber: string;
  serviceDate: string;
  provider: string;
  payerName: string;
  billed: MoneyString;
  insurancePaid: MoneyString;
  adjustments: MoneyString;
  patientResponsibility: MoneyString;
  patientPaid: MoneyString;
  balance: MoneyString;
};
export type Statement = {
  /** The currency and exchange rate from the day it was issued. */
  currency: string;
  pkrPerUsd: string | null;
  pkrRateAt: string | null;
  id: string;
  statementNumber: string;
  statementDate: string;
  dueDate: string;
  amountDue: MoneyString;
  items: StatementItem[];
  status: "ISSUED" | "VOID";
  voidReason: string | null;
  viewedAt: string | null;
  patient: { id: string; firstName: string; lastName: string };
};
export type PracticeContact = {
  name: string;
  phone: string | null;
  contactEmail: string | null;
  streetAddress: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
};
export type StatementDocument = Omit<Statement, "patient"> & {
  patient: { id: string; firstName: string; lastName: string; address: string | null; city: string | null; region: string | null; postalCode: string | null };
  practice: PracticeContact | null;
};
export type PatientBalance = {
  patient: { id: string; firstName: string; lastName: string; hasPortal: boolean };
  balance: MoneyString;
  credit: MoneyString;
  claims: number;
  oldestServiceDate: string;
  lastStatementDate: string | null;
};
export type PatientCredit = {
  claimId: string;
  claimNumber: string;
  serviceDate: string;
  patient: { id: string; firstName: string; lastName: string };
  patientPaid: MoneyString;
  patientResponsibility: MoneyString;
  refunded: MoneyString;
  credit: MoneyString;
};
export type Refund = {
  id: string;
  amount: MoneyString;
  reason: string;
  method: string;
  reference: string | null;
  status: "ISSUED" | "VOID";
  issuedAt: string;
  voidReason: string | null;
  patient: { id: string; firstName: string; lastName: string };
  claim: { id: string; claimNumber: string };
  recordedBy: string;
  /** Reported by Stripe, so it can't be voided by hand. */
  fromStripe: boolean;
};
export type RefundMethod = "CHECK" | "CARD" | "CASH" | "OTHER";

const statementPath = (id: string) => "/statements/" + encodeURIComponent(id);

export const listPatientBalances = () => apiRequest<PatientBalance[]>("/patient-balances");
export const listStatements = (patientId?: string, after?: string) => apiRequest<Statement[]>("/statements" + queryString({ patientId, after }));
export const getStatement = (id: string) => apiRequest<StatementDocument>(statementPath(id));
export const issueStatement = (patientId: string) => apiRequest<Statement>("/statements", { method: "POST", body: JSON.stringify({ patientId }) });
export type StatementRunPreview = {
  minBalance: number;
  skipIfSentWithinDays: number;
  eligible: PatientBalance[];
  total: MoneyString;
  skipped: { belowMinimum: number; sentRecently: number };
};
export type StatementRunResult = {
  issued: Array<{ patientId: string; name: string; statementNumber: string; amountDue: MoneyString; portal: boolean }>;
  failed: Array<{ patientId: string; name: string; reason: string }>;
  total: MoneyString;
  withoutPortal: number;
  skipped: { belowMinimum: number; sentRecently: number };
};
export const previewStatementRun = (minBalance: number, skipIfSentWithinDays: number) =>
  apiRequest<StatementRunPreview>("/statements/batch-preview" + queryString({ minBalance: String(minBalance), skipIfSentWithinDays: String(skipIfSentWithinDays) }));
export const runStatements = (minBalance: number, skipIfSentWithinDays: number) =>
  apiRequest<StatementRunResult>("/statements/batch", { method: "POST", body: JSON.stringify({ minBalance, skipIfSentWithinDays }) });
export const voidStatement = (id: string, reason: string) =>
  apiRequest<StatementDocument>(statementPath(id) + "/void", { method: "POST", body: JSON.stringify({ reason }) });
export const listPatientCredits = () => apiRequest<PatientCredit[]>("/patient-credits");
export const listRefunds = (after?: string) => apiRequest<Refund[]>("/refunds" + queryString({ after }));
export const createRefund = (input: { claimId: string; amount: number; reason: string; method: RefundMethod; reference?: string; issuedOn: string }) =>
  apiRequest<{ id: string }>("/refunds", { method: "POST", body: JSON.stringify(input) });
export const voidRefund = (id: string, reason: string) =>
  apiRequest<{ id: string }>("/refunds/" + encodeURIComponent(id) + "/void", { method: "POST", body: JSON.stringify({ reason }) });

export type ReconciliationRow = {
  id: string;
  reference: string;
  source: "PAYER" | "PATIENT";
  payerName: string;
  paymentDate: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: MoneyString;
  unapplied: MoneyString;
};
export type ReconciliationQueue = {
  unposted: ReconciliationRow[];
  unapplied: ReconciliationRow[];
  unreconciled: ReconciliationRow[];
  expectedDeposits: Array<{ date: string; method: PaymentMethod; count: number; total: MoneyString; paymentIds: string[] }>;
};
export const getReconciliationQueue = () => apiRequest<ReconciliationQueue>("/payments/reconciliation");
export const reconcilePayment = (id: string, depositReference: string) =>
  apiRequest<Payment>(paymentPath(id) + "/reconcile", { method: "POST", body: JSON.stringify({ depositReference }) });

export type RevenueReport = {
  period: { from: string; to: string };
  totals: {
    claims: number;
    charges: MoneyString;
    payerPayments: MoneyString;
    patientPayments: MoneyString;
    refunds: MoneyString;
    collected: MoneyString;
    contractualAdjustments: MoneyString;
    otherAdjustments: MoneyString;
    claimsSubmitted: number;
    claimsDenied: number;
    deniedAmount: MoneyString;
    openDenials: number;
  };
  rates: { denialRate: string | null; netCollectionRate: string | null; daysInAr: string | null };
  receivables: { insurance: MoneyString; patient: MoneyString; buckets: AgingBucket[] };
  byPayer: Array<{ payerName: string; claims: number; billed: MoneyString; paid: MoneyString; denied: number }>;
  byProvider: Array<{ provider: string; claims: number; billed: MoneyString }>;
  denialReasons: Array<{ code: string; label: string; count: number; amount: MoneyString }>;
  monthly: Array<{ month: string; charges: MoneyString; collected: MoneyString }>;
  definitions: Record<string, string>;
};
export const getRevenueReport = (from: string, to: string) => apiRequest<RevenueReport>("/reports/revenue" + queryString({ from, to }));

export type MyBilling = {
  balance: MoneyString;
  onlinePayment: { available: boolean; payable: MoneyString; reason: string };
  practice: PracticeContact | null;
  visits: Array<{
    claimNumber: string;
    serviceDate: string;
    provider: string;
    insurance: string;
    status: string;
    billed: MoneyString;
    insurancePaid: MoneyString;
    adjustments: MoneyString;
    yourShare: MoneyString;
    youPaid: MoneyString;
    youOwe: MoneyString;
  }>;
  statements: Statement[];
  payments: Array<{ id: string; reference: string; paymentDate: string; method: PaymentMethod; amount: MoneyString }>;
  refunds: Array<{ id: string; amount: MoneyString; issuedAt: string; method: string }>;
};
export type MyVisit = {
  id: string;
  serviceAt: string;
  chiefComplaint: string | null;
  clinicalNote: string | null;
  assessment: string | null;
  plan: string | null;
  signedAt: string | null;
  amended: boolean;
  provider: { fullName: string; specialty: string };
  diagnoses: Array<{ code: string; description: string | null }>;
  followUps: Array<{ dueDate: string; reason: string; status: FollowUpStatus }>;
};
export const getMyBilling = () => apiRequest<MyBilling>("/portal/billing");
/** Starts a card payment on the processor's hosted page; send the browser to the returned url. */
export const startOnlinePayment = (amount?: number, saleId?: string) =>
  apiRequest<{ url: string; amount: MoneyString }>("/portal/payments/checkout", { method: "POST", body: JSON.stringify({ amount, saleId }) });
export const getMyStatement = (id: string) => apiRequest<StatementDocument>("/portal/statements/" + encodeURIComponent(id));
export const getMyVisits = () => apiRequest<MyVisit[]>("/portal/visits");

/* ---------- Secure messages ---------- */

export type MessageCategory = "GENERAL" | "APPOINTMENTS" | "CLINICAL" | "BILLING";
export type ThreadSummary = {
  id: string;
  subject: string;
  category: MessageCategory;
  status: "OPEN" | "CLOSED";
  lastMessageAt: string;
  patient: { id: string; firstName: string; lastName: string };
  preview: string;
  lastFromPatient: boolean;
  unread: boolean;
};
export type MessageThread = Omit<ThreadSummary, "preview" | "lastFromPatient" | "unread"> & {
  createdAt: string;
  messages: Array<{
    id: string;
    body: string;
    fromPatient: boolean;
    createdAt: string;
    sender: string;
    attachments: MessageAttachment[];
  }>;
};
export type MessageAttachment = { id: string; fileName: string; mimeType: string; sizeBytes: number };
const threadPath = (id: string) => "/messages/" + encodeURIComponent(id);
export const listThreads = (status: "OPEN" | "CLOSED" = "OPEN", after?: string) => apiRequest<ThreadSummary[]>("/messages" + queryString({ status, after }));
export const getUnreadMessageCount = () => apiRequest<{ count: number }>("/messages/unread-count");
export const getThread = (id: string) => apiRequest<MessageThread>(threadPath(id));
export const startThread = (input: { patientId?: string; category: MessageCategory; subject: string; body: string }) =>
  apiRequest<MessageThread>("/messages", { method: "POST", body: JSON.stringify(input) });
export const replyToThread = (id: string, body: string) =>
  apiRequest<MessageThread>(threadPath(id) + "/replies", { method: "POST", body: JSON.stringify({ body }) });
/** Sends a reply with one file (PDF or photo, up to 15 MB). */
export function sendThreadAttachment(id: string, file: File, body: string) {
  const form = new FormData();
  if (body) form.append("body", body);
  form.append("file", file);
  return apiRequest<MessageThread>(threadPath(id) + "/attachments", { method: "POST", body: form });
}
export const downloadThreadAttachment = (threadId: string, documentId: string) =>
  apiDownload(threadPath(threadId) + "/attachments/" + encodeURIComponent(documentId));
export const updateThread = (id: string, input: { status?: "OPEN" | "CLOSED"; category?: MessageCategory }) =>
  apiRequest<MessageThread | { id: string; movedTo: MessageCategory }>(threadPath(id), { method: "PATCH", body: JSON.stringify(input) });

/* ---------- Eligibility ---------- */

export type EligibilityRow = {
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null };
  nextAppointment: { id: string; startsAt: string } | null;
  policy: {
    id: string;
    payerName: string;
    memberId: string | null;
    groupNumber: string | null;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    eligibilityStatus: EligibilityStatus;
  } | null;
  lastCheck: { status: EligibilityStatus; checkedAt: string; source: string; reference: string | null } | null;
  due: boolean;
};
export type EligibilityCheckRecord = {
  id: string;
  status: EligibilityStatus;
  source: string;
  checkedAt: string;
  reference: string | null;
  summary: { notes?: string; copay?: string; deductibleRemaining?: string; coinsurancePercent?: number } | null;
};
export type EligibilityInput = {
  policyId: string;
  status: "VERIFIED_ACTIVE" | "INACTIVE" | "INFORMATION_REQUIRED" | "MANUAL_REVIEW" | "FAILED";
  method: "PAYER_PORTAL" | "PHONE" | "OTHER";
  reference?: string;
  notes?: string;
  copay?: number;
  deductibleRemaining?: number;
  coinsurancePercent?: number;
};
export const getEligibilityWorklist = () => apiRequest<EligibilityRow[]>("/eligibility/worklist");
export const getEligibilityHistory = (policyId: string) => apiRequest<EligibilityCheckRecord[]>("/eligibility/policies/" + encodeURIComponent(policyId));
export const recordEligibility = (input: EligibilityInput) =>
  apiRequest<EligibilityCheckRecord[]>("/eligibility/checks", { method: "POST", body: JSON.stringify(input) });

/* ---------- Integrations, system status, data management ---------- */

export type IntegrationState = "CONNECTED" | "CONFIGURED" | "NOT_CONFIGURED" | "ERROR";
export type IntegrationStatus = {
  key: string;
  name: string;
  purpose: string;
  state: IntegrationState;
  environment: "PRODUCTION" | "TEST" | null;
  detail: string;
  requirements: string[];
  keys?: { source: "PRACTICE" | "SERVER" | null; webhookUrl: string; unreadable: boolean };
};
export type SystemStatus = {
  checkedAt: string;
  api: { status: string; startedAt: string; uptimeSeconds: number; nodeVersion: string; environment: string; memoryMb: number };
  database: { status: "ok" | "down"; latencyMs: number | null };
  records: { users: Record<string, number>; patients: number; claims: number; activeSessions: number; unreadNotifications: number };
  security: { failedLogins24h: number; lockouts24h: number };
  activity24h: Array<{ action: string; count: number }>;
  integrations: Array<{ key: string; name: string; state: IntegrationState }>;
  notes: string[];
};
export type DuplicateGroup = {
  reason: string;
  patients: Array<{ id: string; firstName: string; lastName: string; dateOfBirth: string | null; email: string | null; phone: string | null; createdAt: string; hasPortal: boolean }>;
};
export type ExportDataset = "patients" | "appointments" | "claims" | "payments" | "audit";
export const listIntegrations = () => apiRequest<IntegrationStatus[]>("/integrations");
export const sendTestEmail = () => apiRequest<{ sentTo: string }>("/integrations/email/test", { method: "POST" });
export const sendTestSms = (phone: string) => apiRequest<{ sentTo: string }>("/integrations/sms/test", { method: "POST", body: JSON.stringify({ phone }) });
export const getSystemStatus = () => apiRequest<SystemStatus>("/system/status");
export const listDuplicatePatients = () => apiRequest<DuplicateGroup[]>("/data/duplicates");
export const downloadExport = (dataset: ExportDataset) => apiDownload("/data/export/" + dataset);

/* ---------- Users & invitations ---------- */

export type OrgUser = {
  id: string;
  email: string;
  role: ApiRole;
  status: "ACTIVE" | "INACTIVE" | "INVITED" | "PENDING_APPROVAL";
  firstName: string | null;
  lastName: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  locked: boolean;
  /** Two-step sign-in is on for this account. */
  twoFactorEnabled?: boolean;
  isSelf: boolean;
  emailVerified: boolean;
  providerProfile: { id: string; fullName: string } | null;
  patientProfile: { id: string } | null;
};

export type Invitation = {
  id: string;
  email: string;
  role: ApiRole;
  firstName: string | null;
  lastName: string | null;
  patientId: string | null;
  providerId: string | null;
  expiresAt: string;
  createdAt: string;
  invitedBy: { email: string; firstName: string | null; lastName: string | null };
};

export const listUsers = () => apiRequest<OrgUser[]>("/users");
export const updateUser = (id: string, input: { role?: ApiRole; status?: "ACTIVE" | "INACTIVE" }) =>
  apiRequest<OrgUser>(`/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const listInvitations = () => apiRequest<Invitation[]>("/invitations");
export const createInvitation = (input: { email: string; role: ApiRole; firstName?: string; lastName?: string; patientId?: string; providerId?: string }) =>
  apiRequest<{ invitation: Invitation; acceptPath: string; delivery: "MANUAL" | "EMAIL" }>("/invitations", { method: "POST", body: JSON.stringify(input) });
export const revokeInvitation = (id: string) =>
  apiRequest<{ success: boolean }>(`/invitations/${encodeURIComponent(id)}`, { method: "DELETE" });

/* ---------- Audit ---------- */

export type AuditEvent = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  actor: { id: string; email: string; firstName: string | null; lastName: string | null; role: ApiRole } | null;
};

export function listAuditEvents(query: { action?: string; userId?: string; cursor?: string; from?: string; to?: string; limit?: number } = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
  return apiRequest<{ items: AuditEvent[]; nextCursor: string | null; actions: string[] }>(`/audit-events?${params}`);
}

/* ---------- Dashboard ---------- */

export type ScheduleRow = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  visitType: VisitType;
  reason: string | null;
  checkedInAt: string | null;
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null };
  provider: { id: string; fullName: string };
};

type SummaryBase = { timeZone: string; today: string; generatedAt: string };

export type AdminSummary = SummaryBase & {
  role: "ADMIN";
  users: { activeByRole: Partial<Record<ApiRole, number>>; inactive: number; pendingInvitations: number };
  patients: { active: number; newLast7Days: number; withPortalAccount: number };
  providers: { total: number; licenseNotVerified: number; notLinkedToAccount: number };
  appointments: { todayByStatus: Partial<Record<AppointmentStatus, number>>; upcomingNext7Days: number };
  security: { failedSignInsLast24h: number };
  recentActivity: Array<{ id: string; action: string; entityType: string; createdAt: string; actor: { email: string; firstName: string | null; lastName: string | null } | null }>;
};

export type ReceptionSummary = SummaryBase & {
  role: "RECEPTIONIST";
  today: { schedule: ScheduleRow[]; byStatus: Partial<Record<AppointmentStatus, number>> };
  missingInformation: { count: number; patients: Array<{ id: string; firstName: string; lastName: string; missing: string[] }> };
  recentOnlineRegistrations: Array<{ id: string; firstName: string; lastName: string; createdAt: string; hasInsurance: boolean }>;
  insuranceVerification: Partial<Record<EligibilityStatus, number>>;
};

export type DoctorSummary = SummaryBase & {
  role: "DOCTOR";
  provider: { id: string; fullName: string; specialty: string; licenseVerification: LicenseVerification } | null;
  today?: { schedule: ScheduleRow[]; waiting: ScheduleRow[]; inProgress: ScheduleRow[]; completed: number };
  nextAppointment?: ScheduleRow | null;
  upcomingNext7Days?: number;
  patientsSeenLast30Days?: number;
};

export type BillingSummary = SummaryBase & {
  role: "BILLING_SPECIALIST";
  completedVisitsLast30Days: number;
  claimsByStatus: Record<string, number>;
  openDenials: number;
  patientsWithoutInsurance: number;
};

export type PatientSummary = SummaryBase & {
  role: "PATIENT";
  patient: { id: string } | null;
  upcoming?: Array<{ id: string; startsAt: string; endsAt: string; status: AppointmentStatus; visitType: VisitType; location: string | null; provider: { fullName: string; specialty: string } }>;
  lastVisit?: { startsAt: string; provider: { fullName: string } } | null;
  insurance?: { payerName: string; eligibilityStatus: EligibilityStatus } | null;
  profileChecklist?: Array<{ key: string; label: string; done: boolean }>;
  unreadNotifications?: number;
};

export type DashboardSummary = AdminSummary | ReceptionSummary | DoctorSummary | BillingSummary | PatientSummary;

export const getDashboardSummary = <T extends DashboardSummary>() => apiRequest<T>("/dashboard/summary");

/* ---------- MedBot (AI assistant) ---------- */

export type AiUnavailableReason = "NOT_CONFIGURED" | "NOT_SANDBOX" | "DISABLED" | "ROLE_DISABLED" | "PLAN_ENDED";

export type AiStatus = {
  available: boolean;
  reason: AiUnavailableReason | null;
  message: string | null;
  model: string;
  /** free: answers come from MedSync's own server. claude: optional, and turned on by the server's owner. */
  engine: "free" | "claude";
  emergencyGuidance: string;
  /** The scribe always needs Claude, even when chat uses the free assistant. */
  scribeAvailable: boolean;
  /** LOCAL: nothing is sent out. For Claude, SANDBOX is demo data, BAA is real data under an agreement, and BLOCKED has no agreement. */
  dataMode: "LOCAL" | "SANDBOX" | "BAA" | "BLOCKED";
  /** What MedBot can look up for this user, as plain-language labels. */
  tools: string[];
};

export type AiSettings = {
  enabled: boolean;
  roles: ApiRole[];
  configured: boolean;
  engine: "free" | "claude";
  model: string;
  sandbox: boolean;
  baaInPlace: boolean;
  knowledge: {
    updatedAt: string | null;
    sources: Array<{ source: string; articles: number; updatedAt: string | null }>;
    live: Array<{ source: string; publisher: string; resting: boolean; recentFailures: number }>;
  };
};

export type AiSource = { title: string; url: string; publisher: string };

/** A change MedBot prepared, for the person to confirm. */
export type AiAction = {
  id: string;
  summary: { title: string; confirm: string; rows: Array<{ label: string; value: string }>; note?: string };
  /** PENDING, RUNNING, DONE, FAILED, CANCELLED or EXPIRED. */
  status: string;
  expiresAt: string;
};

export type AiConversationSummary = { id: string; title: string; lastMessageAt: string; createdAt: string };

export type AiChatMessage = {
  id: string;
  role: "USER" | "ASSISTANT";
  text: string;
  tools: string[];
  emergency: boolean;
  guidance: string | null;
  sources: AiSource[];
  suggestions: string[];
  action: AiAction | null;
  createdAt: string;
};

export type AiConversation = AiConversationSummary & { messages: AiChatMessage[] };

export type AiChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "emergency"; guidance: string }
  | { type: "tool"; name: string; label: string }
  | { type: "text"; delta: string }
  | { type: "sources"; sources: AiSource[] }
  | { type: "suggestions"; suggestions: string[] }
  | { type: "action"; action: AiAction }
  | { type: "notice"; message: string }
  | { type: "error"; message: string }
  | { type: "done"; messageId: string };

export const confirmAiAction = (id: string) => apiRequest<AiAction & { message: string }>(`/ai/actions/${encodeURIComponent(id)}/confirm`, { method: "POST" });
export const cancelAiAction = (id: string) => apiRequest<AiAction & { message: string }>(`/ai/actions/${encodeURIComponent(id)}/cancel`, { method: "POST" });
export const getAiStatus = () => apiRequest<AiStatus>("/ai/status");
export const getAiSettings = () => apiRequest<AiSettings>("/ai/settings");
export const updateAiSettings = (input: { enabled?: boolean; roles?: ApiRole[] }) =>
  apiRequest<AiSettings>("/ai/settings", { method: "PUT", body: JSON.stringify(input) });
export const listAiConversations = () => apiRequest<AiConversationSummary[]>("/ai/conversations");
export const getAiConversation = (id: string) => apiRequest<AiConversation>(`/ai/conversations/${encodeURIComponent(id)}`);
export const deleteAiConversation = (id: string) => apiRequest<void>(`/ai/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
export const deleteAllAiConversations = () => apiRequest<{ deleted: number }>("/ai/conversations", { method: "DELETE" });

/**
 * Sends a message and calls onEvent for each server-sent event as MedBot answers.
 * Access and validation errors arrive before the stream and throw an ApiError.
 */
export async function streamAiChat(
  input: { conversationId?: string; message: string },
  onEvent: (event: AiChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const init: RequestOptions = { method: "POST", body: JSON.stringify(input), headers: { Accept: "text/event-stream" }, signal };
  let response = await send("/ai/chat", init);
  if (response.status === 401 && (await refreshSession())) response = await send("/ai/chat", init);
  if (!response.ok) throw await toApiError(response);
  if (!response.body) throw new ApiError(SERVICE_UNAVAILABLE, 0);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        try {
          onEvent(JSON.parse(line.slice(6)) as AiChatEvent);
        } catch {
          // Ignore a malformed event rather than abandoning the reply.
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}

/* ---------- My work ---------- */

export type WorkPriority = "high" | "medium" | "low";

export type WorkItem = {
  id: string;
  queue: string;
  title: string;
  detail: string;
  href: string;
  priority: WorkPriority;
  dueAt: string | null;
  amount: MoneyString | null;
  assignedToMe: boolean;
  assignee: string | null;
};

export type WorkList = {
  generatedAt: string;
  timeZone: string;
  counts: { total: number; high: number; assignedToMe: number };
  items: WorkItem[];
};

export const getMyWork = () => apiRequest<WorkList>("/work");

/* ---------- Automations ---------- */

export type AutomationRun = {
  id: string;
  key: string;
  trigger: "SCHEDULED" | "MANUAL";
  status: "RUNNING" | "SUCCESS" | "FAILED";
  itemsAffected: number;
  summary: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type Automation = {
  key: string;
  name: string;
  description: string;
  effect: string;
  schedule: string;
  enabled: boolean;
  defaultEnabled: boolean;
  lastRun: AutomationRun | null;
};

export const listAutomations = () => apiRequest<Automation[]>("/automations");
export const listAutomationRuns = (key?: string) => apiRequest<AutomationRun[]>(`/automations/runs${queryString({ key })}`);
export const setAutomationEnabled = (key: string, enabled: boolean) =>
  apiRequest<Automation>(`/automations/${encodeURIComponent(key)}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
export const runAutomation = (key: string) => apiRequest<AutomationRun>(`/automations/${encodeURIComponent(key)}/run`, { method: "POST" });

/* ---------- Performance reports ---------- */

export type PayerScore = {
  claimsSubmitted: number;
  withPayerResponse: number;
  awaitingResponse: number;
  firstPassAccepted: number;
  /** Percent with one decimal; null when nothing to divide by. */
  firstPassRate: number | null;
  rejected: number;
  claimsDenied: number;
  denialRate: number | null;
  claimsPaid: number;
  averageDaysToPay: number | null;
  medianDaysToPay: number | null;
  billed: MoneyString;
  payerPaid: MoneyString;
  outstanding: MoneyString;
};

export type PayerScorecard = {
  period: { from: string; to: string };
  totals: PayerScore;
  payers: Array<PayerScore & { payerName: string }>;
  definitions: Record<string, string>;
};

export type VisitStats = {
  booked: number;
  cancelled: number;
  cancellationRate: number | null;
  lateCancellations: number;
  noShows: number;
  noShowRate: number | null;
  checkedIn: number;
  averageWaitMinutes: number | null;
  medianWaitMinutes: number | null;
  longWait90thPercentileMinutes: number | null;
  waitsMeasured: number;
};

export type OperationsReport = {
  period: { from: string; to: string };
  scope: "ORGANIZATION" | "MY_SCHEDULE";
  totals: VisitStats;
  byWeekday: Array<VisitStats & { weekday: string }>;
  byClinician: Array<VisitStats & { clinician: string }>;
  arrival: { medianMinutesFromStart: number | null; measured: number };
  bookingChannels: Array<{ channel: string; count: number }>;
  definitions: Record<string, string>;
};

export const getPayerScorecard = (from: string, to: string) => apiRequest<PayerScorecard>("/reports/payers" + queryString({ from, to }));
export const getOperationsReport = (from: string, to: string) => apiRequest<OperationsReport>("/reports/operations" + queryString({ from, to }));
