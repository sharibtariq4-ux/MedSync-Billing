// Website › shared logic (lib)
// What it does: Talks to the API about hospitals, sign-up with IDs, the Admin Panel, team chat and access requests.
import { apiRequest, type Feature, type SessionUser, type Weekday, type WeeklySchedule } from "./api-client";
import type { ApiRole } from "./roles";

const id = encodeURIComponent;
const post = <T>(path: string, body: unknown = {}, init: { skipRefresh?: boolean } = {}) =>
  apiRequest<T>(path, { method: "POST", body: JSON.stringify(body), ...init });
const put = <T>(path: string, body: unknown) => apiRequest<T>(path, { method: "PUT", body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => apiRequest<T>(path, { method: "PATCH", body: JSON.stringify(body) });
const remove = <T>(path: string) => apiRequest<T>(path, { method: "DELETE" });
function search(values: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export type AccountType = "SOLO_DOCTOR" | "SMALL_PRACTICE" | "HOSPITAL" | "BILLING_AGENCY";
export type AnyAccountType = AccountType | "PLATFORM";
export const ACCOUNT_TYPE_LABELS: Record<AnyAccountType, string> = {
  SOLO_DOCTOR: "Single Doctor",
  SMALL_PRACTICE: "Clinic",
  HOSPITAL: "Hospital",
  BILLING_AGENCY: "Billing Agency",
  PLATFORM: "MedSync Platform",
};
export const SHIFTS = ["Morning", "Evening", "Night"];
export const GENDERS = ["Male", "Female", "Other"];

/* ---------- Sign-up and one-time codes ---------- */

export type HospitalLookup = { hospitalEmail?: string; hospitalCode?: string; qrCode?: string };
export type SignUpInput = HospitalLookup & {
  role: ApiRole;
  firstName: string;
  lastName: string;
  fatherName: string;
  phone: string;
  memberCode: string;
  age: number;
  address: string;
  email: string;
  password: string;
  gender: string;
  nationalId?: string;
  emergencyPhone?: string;
  acceptTerms: boolean;
  specialty?: string;
  experienceYears?: number;
  qualification?: string;
  licenseNumber?: string;
  consultationFee?: number;
  timings?: { days: Weekday[]; start: string; end: string };
  shift?: string;
  /** Checked again on the server. */
  confirmPassword?: string;
};
export type SignUpResult = { next: "VERIFY_EMAIL" | "LOG_IN" | "WAIT_FOR_APPROVAL"; email: string; memberCode: string };

const open = { skipRefresh: true };
export const signUp = (input: SignUpInput) => post<SignUpResult>("/auth/sign-up", input, open);
export type QrPreview = { hospital: string; memberCode: string | null; hasAccount: boolean };
/** After the Admin asked for changes: the pass comes from the login answer (CHANGES_REQUESTED). */
export type ResubmitDetails = {
  role: ApiRole; memberCode: string | null; note: string | null;
  firstName: string | null; lastName: string | null; fatherName: string | null; phone: string | null; age: number | null;
  gender: string | null; address: string | null; emergencyPhone: string | null; email: string; shift: string | null; hasNationalId: boolean;
  specialty: string | null; experienceYears: number | null; qualification: string | null; licenseNumber: string | null;
  consultationFee: number | null; timings: { days: Weekday[]; start: string; end: string } | null;
};
export type ResubmitInput = Omit<SignUpInput, keyof HospitalLookup | "role" | "memberCode" | "email" | "password" | "acceptTerms" | "confirmPassword"> & { token: string };
export const getResubmitDetails = (token: string) => post<ResubmitDetails>("/auth/sign-up/resubmit/details", { token }, open);
export const resubmitSignUp = (input: ResubmitInput) => post<{ resubmitted: true }>("/auth/sign-up/resubmit", input, open);
/** Kept only for this browser tab, and only until the person sends their changes. */
export const RESUBMIT_KEY = "medsync.resubmit";
export const previewQr = (qrCode: string) => post<QrPreview>("/auth/qr-preview", { qrCode }, open);
export const requestSignInCode = (input: { identifier: string; email?: string; channel: "EMAIL" | "SMS"; purpose: "LOGIN" | "RESET" }) =>
  post<{ sent: true; minutes: number }>("/auth/code/request", input, open);
export const signInWithCode = (input: { identifier: string; email?: string; code: string; portal?: ApiRole; hospital?: string }) =>
  post<{ user: SessionUser } | { twoFactorRequired: true; challenge: string }>("/auth/code/login", input, open);
export const resetWithCode = (input: { identifier: string; code: string; password: string }) =>
  post<{ success: true; role: ApiRole }>("/auth/code/reset", input, open);

/* ---------- Hospitals and doctors ---------- */

export type MyHospital = { id: string; name: string; accountType: AnyAccountType; status: "ACTIVE" | "PENDING_APPROVAL" | "INACTIVE" | "INVITED"; current: boolean };
export const listMyHospitals = () => apiRequest<MyHospital[]>("/hospitals");
export const joinHospital = (input: HospitalLookup) =>
  post<{ status: "JOINED" | "WAITING"; hospital: { id: string; name: string }; appointmentCode: string | null }>("/hospitals/join", input);
export const switchHospital = (organizationId: string) => post<{ user: SessionUser }>("/auth/switch-hospital", { organizationId });

export type DirectoryDoctor = {
  id: string;
  name: string;
  memberCode: string | null;
  avatarUrl: string | null;
  specialty: string;
  qualifications: string | null;
  experienceYears: number | null;
  consultationFee: string | null;
  department: string | null;
  location: string | null;
  weeklySchedule: Partial<WeeklySchedule>;
  rating: { average: number; count: number } | null;
  chat: { appointmentId: string | null; lockedReason: string | null } | null;
};
export const listDoctors = () =>
  apiRequest<{ hospital: { id: string; name: string; currency: string }; doctors: DirectoryDoctor[] }>("/doctors");

export type MyDetails = {
  memberCode: string | null;
  fatherName: string | null;
  age: number | null;
  ageRecordedAt: string | null;
  gender: string | null;
  address: string | null;
  emergencyPhone: string | null;
  nationalIdMasked: string | null;
  shift: string | null;
  department: { name: string } | null;
  hospital: { name: string; joinCode: string | null };
  doctor: null | { specialty: string; experienceYears: number | null; qualifications: string | null; licenseNumber: string | null; consultationFee: string | null };
};
export const getMyDetails = () => apiRequest<MyDetails>("/me/details");
export const updateMyDetails = (input: Partial<{ fatherName: string; age: number; gender: string; address: string; emergencyPhone: string; nationalId: string }>) =>
  patch<MyDetails>("/me/details", input);

export type PatientQr = {
  code: string;
  link: string;
  qrDataUrl: string;
  expiresAt: string;
  hospital: { name: string; joinCode: string | null };
  patient: { name: string; memberCode: string | null };
  appointment: null | { code: string | null; startsAt: string; doctor: string };
  /** False when the link points at localhost, so a phone can't open it. */
  phoneReady?: boolean;
};
export const createPatientQr = (input: { patientId: string; appointmentId?: string; providerId?: string; startsAt?: string; visitType?: string }) =>
  post<PatientQr>("/enrollment-codes", input);

/* ---------- Chat ---------- */

export type ChatPerson = { id: string; name: string; role: ApiRole; roleLabel: string; memberCode: string | null; hospital: string; /** "Dr. Ali - Doctor - DOC-2001 - Shifa Hospital" */ label: string };
export type ChatSummary = {
  id: string;
  /** The appointment ID or the conversation ID. */
  linkId: string | null;
  kind: "APPOINTMENT" | "CONVERSATION";
  appointment: { id: string; startsAt: string } | null;
  person: ChatPerson | null;
  hospital: string;
  lockedReason: string | null;
  lastMessageAt: string | null;
  preview: string;
  unread: boolean;
};
export type ChatMessage = { id: string; body: string; createdAt: string; mine: boolean; sender: string };
export type ChatRoom = ChatSummary & { messages: ChatMessage[]; older: boolean };
export type ChatContacts = {
  people: ChatPerson[];
  appointments: Array<{ id: string; code: string | null; startsAt: string; person: ChatPerson; lockedReason: string | null }>;
};
export const listChats = () => apiRequest<ChatSummary[]>("/chats");
export const getUnreadChats = () => apiRequest<{ count: number }>("/chats/unread-count");
export const getChatContacts = (q?: string) => apiRequest<ChatContacts>(`/chats/contacts${search({ q })}`);
export const getChat = (room: string) => apiRequest<ChatRoom>(`/chats/${id(room)}`);
export const getOlderMessages = (room: string, before: string) =>
  apiRequest<{ older: boolean; messages: ChatMessage[] }>(`/chats/${id(room)}/older${search({ before })}`);
export const openChatWith = (userId: string) => post<ChatRoom>(`/chats/with/${id(userId)}`);
export const openAppointmentChat = (appointmentId: string) => post<ChatRoom>(`/chats/appointment/${id(appointmentId)}`);
export const sendChatMessage = (room: string, body: string) => post<ChatRoom>(`/chats/${id(room)}/messages`, { body });

/* ---------- Admin Panel ---------- */

export type PanelHospital = {
  id: string;
  name: string;
  accountType: AccountType;
  joinCode: string | null;
  hospitalEmail: string | null;
  status: "ACTIVE" | "INACTIVE";
  departments: Array<{ id: string; name: string }>;
};
export type NamedHospital = { id: string; name: string };
export type PanelQuery = { q?: string; organizationId?: string; after?: string; status?: PersonStatusFilter; specialty?: string; shift?: string };
export type PersonStatusFilter = "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED";
export type AccessState = "ON" | "OFF" | "BLOCKED" | "PENDING" | "NO_ACCOUNT";
export type PanelPerson = {
  id: string;
  userId: string | null;
  memberCode: string | null;
  name: string;
  firstName: string | null;
  lastName: string | null;
  fatherName: string | null;
  phone: string | null;
  email: string | null;
  hospital: NamedHospital;
  hospitals: NamedHospital[];
  doctor: string | null;
  access: AccessState;
  offByPlatform: boolean;
  chatEnabled: boolean;
  lastLoginAt: string | null;
  isMainProfile?: boolean;
  shift?: string | null;
  department?: { id: string; name: string } | null;
  specialty?: string | null;
  experienceYears?: number | null;
  consultationFee?: string | null;
  weeklySchedule?: Record<string, Array<{ start: string; end: string }>> | null;
  /** Paused after too many wrong passwords. */
  locked?: boolean;
  viaAgency?: boolean;
  /** Patients who have a login. */
  plan?: null | { endsAt: string; trial: boolean; ended: boolean };
};
export type PanelRequest = {
  id: string;
  memberCode: string | null;
  name: string;
  fatherName: string | null;
  phone: string | null;
  email: string | null;
  hospital: NamedHospital;
  enrollment: "PENDING" | "CHANGES_REQUESTED" | "REJECTED";
  rejectionReason?: string | null;
  changesNote?: string | null;
  joiningAnotherHospital: boolean;
  specialty: string | null;
  experienceYears: number | null;
  qualification: string | null;
  licenseNumber: string | null;
  createdAt: string;
};
export type OpenId = { code: string; name: string; email: string | null; phone: string | null; hospital: NamedHospital; createdAt: string; note: string | null; expiresAt: string | null; expired: boolean };
export type PanelPeople = { rows: PanelPerson[]; requests: PanelRequest[]; openIds: OpenId[] };

export const getPanelHospitals = () => apiRequest<{ isSuperAdmin: boolean; hospitals: PanelHospital[] }>("/panel/hospitals");
export const getPanelPeople = (role: ApiRole, query: PanelQuery) => apiRequest<PanelPeople>(`/panel/people${search({ role, ...query })}`);
export const approvePerson = (person: string) => post(`/panel/people/${id(person)}/approve`);
export const rejectPerson = (person: string, reason: string) => post(`/panel/people/${id(person)}/reject`, { reason });
export const setPersonAccess = (person: string, access: "ON" | "OFF" | "BLOCKED", everywhere = false) =>
  put(`/panel/people/${id(person)}/access`, { access, ...(everywhere ? { everywhere } : {}) });
export const setPersonChat = (person: string, enabled: boolean) => put(`/panel/people/${id(person)}/chat`, { enabled });
export const extendPatientPlan = (person: string, months: number) => post(`/panel/people/${id(person)}/plan`, { months });
export type PersonEdit = Partial<{
  firstName: string; lastName: string; fatherName: string; phone: string; shift: string; departmentId: string; specialty: string; experienceYears: number; consultationFee: number;
  timings: { days: Weekday[]; start: string; end: string };
}>;
export const editPerson = (person: string, input: PersonEdit) => patch(`/panel/people/${id(person)}`, input);
export const addDoctorHospital = (person: string, organizationId: string) => post(`/panel/people/${id(person)}/hospitals`, { organizationId });
export const removeDoctorHospital = (person: string, organizationId: string) => remove(`/panel/people/${id(person)}/hospitals/${id(organizationId)}`);
export type CreatedId = { code: string; expiresAt: string; hospital: { name: string; joinCode: string | null; hospitalEmail: string | null } };
export const createMemberId = (input: { role: ApiRole; organizationId: string; firstName?: string; lastName?: string; email?: string; phone?: string; note?: string; expiresInDays?: number }) =>
  post<CreatedId>("/panel/ids", input);
/** Revokes an unused ID. */
export const deleteMemberId = (code: string) => remove(`/panel/ids/${id(code)}`);

export type IdStatus = "UNUSED" | "USED" | "EXPIRED" | "REVOKED";
export type IssuedId = {
  code: string; role: ApiRole; hospital: NamedHospital & { joinCode: string | null }; note: string | null; status: IdStatus;
  expected: { firstName: string | null; lastName: string | null; phone: string | null; email: string | null };
  expiresAt: string | null; createdAt: string; usedBy: { id: string; name: string } | null; usedAt: string | null;
};
export const listIssuedIds = (query: { role?: ApiRole; status?: IdStatus; organizationId?: string }) => apiRequest<IssuedId[]>(`/panel/ids${search(query)}`);

/* ---------- Approvals and sign-in help (Admin; receptionists for patients) ---------- */

export type PersonState = "PENDING" | "CHANGES_REQUESTED" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "DELETED";
export type PanelSummary = {
  pending: { total: number } & Record<"DOCTOR" | "RECEPTIONIST" | "BILLING_SPECIALIST" | "PATIENT", number>;
  active: Record<"DOCTOR" | "RECEPTIONIST" | "BILLING_SPECIALIST" | "PATIENT" | "ADMIN", number>;
  unusedIds: number;
  recent: Array<{ id: string; name: string; role: ApiRole; memberCode: string | null; createdAt: string; status: PersonState }>;
};
export type Approval = {
  id: string; name: string; role: ApiRole; memberCode: string | null; phone: string | null; hospital: NamedHospital; createdAt: string;
  emailVerified: boolean; joiningAnotherHospital: boolean; changesRequested: boolean; resubmittedAt: string | null; idMismatch: string[];
};
export type PersonDetails = {
  id: string; role: ApiRole; status: PersonState; hospital: NamedHospital; memberCode: string | null;
  firstName: string | null; lastName: string | null; fatherName: string | null; phone: string | null; age: number | null; gender: string | null;
  address: string | null; emergencyPhone: string | null; email: string | null; emailVerified: boolean;
  /** Masked, e.g. 35202-*****-1. */
  cnic: string | null; canRevealCnic: boolean;
  doctor: null | { specialty: string | null; experienceYears: number | null; qualification: string | null; licenseNumber: string | null; consultationFee: string | null; currency: string; timings: { days: Weekday[]; start: string; end: string } | null };
  shift: string | null; createdAt: string; termsAcceptedAt: string | null; lastLoginAt: string | null; locked: boolean;
  changesNote: string | null; resubmittedAt: string | null; rejectionReason: string | null;
  expected: null | { firstName: string | null; lastName: string | null; phone: string | null; note: string | null };
  idMismatch: string[]; joiningAnotherHospital: boolean;
};
export type ResetVia = "EMAIL" | "SMS" | "COPY";
export type ResetResult = { via: ResetVia; expiresAt: string; link?: string };

/** The Admin Panel reaches everyone in the hospital; "patients" is the receptionist's patient-only version. */
export type Reach = "panel" | "patients";
const personPath = (reach: Reach, person: string) => (reach === "panel" ? `/panel/people/${id(person)}` : `/patient-access/people/${id(person)}`);

/** How much of the account's package is used. `allowed: null` means no limit. */
export type Usage = { used: number; allowed: number | null };
export type AccountUsage = {
  organization: { id: string; name: string };
  type: AnyAccountType;
  packageName: string;
  admins: Usage;
  doctors: Usage;
  receptionists: Usage;
  billers: Usage;
  patientsThisMonth: Usage;
};
export const getUsage = (organizationId?: string) => apiRequest<AccountUsage>(`/panel/usage${search({ organizationId })}`);
export const getPanelSummary = (organizationId?: string) => apiRequest<PanelSummary>(`/panel/summary${search({ organizationId })}`);
export const listApprovals = (reach: Reach, query: { role?: ApiRole; organizationId?: string } = {}) =>
  apiRequest<Approval[]>(reach === "panel" ? `/panel/approvals${search(query)}` : "/patient-access/requests");
export const getPersonDetails = (reach: Reach, person: string) => apiRequest<PersonDetails>(reach === "panel" ? `${personPath(reach, person)}/details` : personPath(reach, person));
export const revealCnic = (person: string) => post<{ cnic: string }>(`/panel/people/${id(person)}/reveal-cnic`);
export const approveRequest = (reach: Reach, person: string) => post(`${personPath(reach, person)}/approve`);
export const rejectRequest = (reach: Reach, person: string, reason: string) => post(`${personPath(reach, person)}/reject`, { reason });
export const askForChanges = (reach: Reach, person: string, note: string) => post(`${personPath(reach, person)}/request-changes`, { note });
export const sendResetLink = (reach: Reach, person: string, via: ResetVia) => post<ResetResult>(`${personPath(reach, person)}/reset-link`, { via });
export const unlockPerson = (reach: Reach, person: string) => post(`${personPath(reach, person)}/unlock`);
/** The verification email didn't arrive: a new code (at most one a minute). */
export const resendPersonCode = (reach: Reach, person: string) =>
  post<{ sent: boolean; email: string; waitSeconds: number }>(`${personPath(reach, person)}/verification-code`);
/** Staff confirm the email is the person's own, when the code never arrives. */
export const confirmPersonEmail = (reach: Reach, person: string) => post<{ confirmed: true }>(`${personPath(reach, person)}/confirm-email`);
export const forceLogout = (person: string) => post(`/panel/people/${id(person)}/logout`);
/** Soft delete. */
export const deletePerson = (person: string) => remove(`/panel/people/${id(person)}`);
/** The login linked to a patient chart, if there is one. */
export const getChartAccount = (patientId: string) => apiRequest<{ userId: string | null }>(`/patient-access/charts/${id(patientId)}/account`);
export const createPatientId = (input: { firstName?: string; lastName?: string; phone?: string }) =>
  post<{ id: string; memberCode: string; firstName: string; lastName: string }>("/patient-access/ids", input);

export type PanelAppointment = {
  id: string;
  code: string | null;
  startsAt: string;
  timeZone: string;
  status: string;
  hospital: NamedHospital;
  doctor: { name: string; memberCode: string | null };
  patient: { name: string; memberCode: string | null };
  fee: { total: string; status: string } | null;
  chatLockedReason: string | null;
};
export const getPanelAppointments = (query: PanelQuery) => apiRequest<PanelAppointment[]>(`/panel/appointments${search(query)}`);

export type ChatPermissions = { rules: Array<[ApiRole, ApiRole]>; off: Array<{ a: ChatPerson; b: ChatPerson; since: string }> };
export const getChatPermissions = (organizationId: string) => apiRequest<ChatPermissions>(`/panel/chat-permissions/${id(organizationId)}`);
export const findChatPeople = (organizationId: string, q: string) =>
  apiRequest<ChatPerson[]>(`/panel/chat-permissions/${id(organizationId)}/people${search({ q })}`);
export const setChatPermission = (input: { organizationId: string; userAId: string; userBId: string; enabled: boolean }) =>
  put<ChatPermissions>("/panel/chat-permissions", input);

export type PanelChat = {
  id: string;
  linkId: string | null;
  kind: "APPOINTMENT" | "CONVERSATION";
  hospital: NamedHospital;
  people: string[];
  enabled: boolean;
  lockedReason: string | null;
  messageCount: number;
  lastMessageAt: string | null;
};
export const getPanelChats = (query: PanelQuery) => apiRequest<PanelChat[]>(`/panel/chats${search(query)}`);
export const setPanelChat = (room: string, enabled: boolean) => put(`/panel/chats/${id(room)}`, { enabled });

export type Cycle = "MONTHLY" | "YEARLY";
export type PackagePlan = {
  type: AccountType;
  name: string;
  monthlyPrice: string;
  yearlyPrice: string;
  currency: string;
  maxDoctors: number | null;
  maxReceptionists: number | null;
  maxBillers: number | null;
  maxPatientsPerMonth: number | null;
  maxConnections: number | null;
  maxAdmins?: number | null;
  /** Portals people in this package can sign in to. */
  portals?: ApiRole[];
  features?: Feature[];
};
export type Limit = { used: number; allowed: number | null; remaining: number | null };
export type PanelAccount = {
  id: string;
  name: string;
  type: AccountType;
  packageName: string;
  joinCode: string | null;
  hospitalEmail: string | null;
  active: boolean;
  subscription: null | { cycle: Cycle; price: string; currency: string; startsAt: string; expiresAt: string; expired: boolean; trial: boolean };
  limits?: { doctors: Limit; receptionists: Limit; billers: Limit; patientsThisMonth: Limit; connections: Limit };
  connectedTo: NamedHospital[];
  agencies: NamedHospital[];
  departments: Array<{ id: string; name: string }>;
  /** Which limits are this account's own (set by the Super Admin) rather than the package's. */
  custom?: { doctors: boolean; receptionists: boolean; billers: boolean; patientsPerMonth: boolean } | null;
  portals?: ApiRole[];
  features?: Feature[];
};
export const getPlans = () => apiRequest<PackagePlan[]>("/panel/plans");
export const updatePlan = (type: AccountType, input: Omit<PackagePlan, "type" | "monthlyPrice" | "yearlyPrice"> & { monthlyPrice: number; yearlyPrice: number }) =>
  put<PackagePlan>(`/panel/plans/${type}`, input);
export const getAccounts = (query: PanelQuery) => apiRequest<PanelAccount[]>(`/panel/accounts${search(query)}`);
export const createAccount = (input: { type: AccountType; name: string; joinCode?: string; hospitalEmail: string; timezone: string; currency: string; cycle: Cycle; price?: number }) =>
  post<{ id: string; name: string; joinCode: string }>("/panel/accounts", input);
export const updateAccount = (account: string, input: Partial<{ name: string; hospitalEmail: string; joinCode: string; active: boolean }>) =>
  patch(`/panel/accounts/${id(account)}`, input);
export const changePackage = (account: string, input: { type: AccountType; cycle: Cycle; price?: number }) => put(`/panel/accounts/${id(account)}/package`, input);
/** Super Admin only. The account is closed and everyone is signed out; its records are kept. */
export const deleteAccount = (account: string) => remove(`/panel/accounts/${id(account)}`);
export const renewPackage = (account: string) => post<{ expiresAt: string }>(`/panel/accounts/${id(account)}/renew`);
export const connectAgency = (agency: string, organizationId: string) => post(`/panel/accounts/${id(agency)}/connections`, { organizationId });
export const disconnectAgency = (agency: string, organizationId: string) => remove(`/panel/accounts/${id(agency)}/connections/${id(organizationId)}`);
export const addDepartment = (organizationId: string, name: string) => post<{ id: string; name: string }>("/panel/departments", { organizationId, name });
export const deleteDepartment = (department: string) => remove(`/panel/departments/${id(department)}`);

/* ---------- Stage 15: hospitals, purchases, admins, login activity, sending IDs ---------- */

/** null: use the package's number. 0: that role (and its portal) is off for the account. */
export type SeatLimits = { doctors: number | null; receptionists: number | null; billers: number | null; patientsPerMonth: number | null };
export type NewHospitalInput = SeatLimits & {
  type: AccountType;
  hospitalName: string;
  hospitalEmail: string;
  phone?: string;
  country: "PK" | "OTHER";
  timezone?: string;
  cycle: Cycle;
  price?: number;
  adminFirstName?: string;
  adminLastName?: string;
};
/** Shown once: the temporary password is never shown again (only its hash is kept). */
export type Credentials = {
  hospitalName: string;
  hospitalCode: string;
  hospitalEmail: string;
  adminId: string;
  adminRole: ApiRole;
  adminEmail?: string;
  email?: string;
  temporaryPassword: string;
  expiresAt: string;
  loginUrl: string;
};
export const createHospitalWithAdmin = (input: NewHospitalInput) => post<Credentials>("/panel/accounts/with-admin", input);
export const setAccountLimits = (account: string, input: SeatLimits) => put<{ saved: true }>(`/panel/accounts/${id(account)}/limits`, input);

export type HospitalAdmin = {
  id: string;
  name: string;
  email: string;
  memberCode: string | null;
  role: ApiRole;
  status: "ACTIVE" | "PENDING_APPROVAL" | "INACTIVE" | "INVITED";
  blockedAt: string | null;
  waitingForFirstSignIn: boolean;
  temporaryPasswordExpired: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  organization: { id: string; name: string; accountType: AccountType; joinCode: string | null; hospitalEmail: string | null };
};
export const getHospitalAdmins = () => apiRequest<HospitalAdmin[]>("/panel/admins");
export const newTemporaryPassword = (user: string) =>
  post<{ temporaryPassword: string; expiresAt: string; adminId: string | null; email: string | null; hospitalCode: string | null; hospitalName: string }>(`/panel/admins/${id(user)}/temporary-password`);

export type Purchase = {
  id: string;
  plan: string;
  planType: AccountType;
  cycle: Cycle;
  amount: string;
  currency: string;
  status: "TEST" | "PAID";
  provider: string;
  hospitalName: string;
  buyerEmail: string;
  buyerPhone: string;
  hospital: null | { id: string; name: string; code: string | null; deleted: boolean };
  admin: null | { id: string; memberCode: string | null; status: string | null; signedIn: boolean };
  createdAt: string;
};
export const getPurchases = (query: { status?: "TEST" | "PAID"; after?: string } = {}) => apiRequest<Purchase[]>(`/panel/purchases${search(query)}`);

export type CheckoutInput = { plan: AccountType; cycle: Cycle; hospitalName: string; hospitalEmail: string; phone: string; country: "PK" | "OTHER"; timezone?: string; yourName?: string };
export const checkoutStatus = () => post<{ open: boolean; mode: "test" }>("/purchases/status", {}, open);
export const checkout = (input: CheckoutInput) => post<Credentials & { status: "TEST" | "PAID"; plan: string }>("/purchases/checkout", input, open);

export type LoginActivityRow = {
  id: string;
  name: string;
  role: ApiRole;
  memberCode: string | null;
  device: string;
  ipAddress: string | null;
  emailed: boolean;
  /** Whether the Super Admin's notice went out. */
  ownerEmailed?: boolean;
  createdAt: string;
  unread: boolean;
  /** Only in the Super Admin's list of every hospital. */
  hospital?: { name: string; code: string | null };
};
export const getLoginActivity = (query: { role?: ApiRole; from?: string; to?: string; after?: string } = {}) =>
  apiRequest<{ unread: number; everyHospital?: boolean; rows: LoginActivityRow[] }>(`/login-activity${search(query)}`);
export const getLoginUnread = () => apiRequest<{ count: number }>("/login-activity/unread");
export const markLoginActivitySeen = () => post<{ count: number }>("/login-activity/seen");

/** Sends an ID (staff or patient) with the hospital's name, code and the sign-up link. */
export const shareIdByEmail = (input: { code: string; to: string; link?: string }) => post<{ sent: true }>("/share/email", input);
export const shareIdByWhatsApp = (input: { code: string; to?: string; link?: string }) =>
  post<{ mode: "link"; url: string } | { mode: "sent" }>("/share/whatsapp", input);
