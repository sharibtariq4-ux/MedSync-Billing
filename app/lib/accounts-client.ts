import { apiRequest, type SessionUser, type Weekday, type WeeklySchedule } from "./api-client";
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

export type AccountType = "SOLO_DOCTOR" | "HOSPITAL" | "BILLING_AGENCY";
export type AnyAccountType = AccountType | "PLATFORM";
export const ACCOUNT_TYPE_LABELS: Record<AnyAccountType, string> = {
  SOLO_DOCTOR: "Solo Doctor",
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
};
export type SignUpResult = { next: "VERIFY_EMAIL" | "LOG_IN" | "WAIT_FOR_APPROVAL"; email: string; memberCode: string };

const open = { skipRefresh: true };
export const signUp = (input: SignUpInput) => post<SignUpResult>("/auth/sign-up", input, open);
export type QrPreview = { hospital: string; memberCode: string | null; hasAccount: boolean };
export const previewQr = (qrCode: string) => post<QrPreview>("/auth/qr-preview", { qrCode }, open);
export const requestSignInCode = (input: { identifier: string; email?: string; channel: "EMAIL" | "SMS"; purpose: "LOGIN" | "RESET" }) =>
  post<{ sent: true; minutes: number }>("/auth/code/request", input, open);
export const signInWithCode = (input: { identifier: string; email?: string; code: string; portal?: ApiRole }) =>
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
export type PanelQuery = { q?: string; organizationId?: string; after?: string };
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
  enrollment: "PENDING" | "REJECTED";
  joiningAnotherHospital: boolean;
  specialty: string | null;
  experienceYears: number | null;
  qualification: string | null;
  licenseNumber: string | null;
  createdAt: string;
};
export type OpenId = { code: string; name: string; email: string | null; phone: string | null; hospital: NamedHospital; createdAt: string };
export type PanelPeople = { rows: PanelPerson[]; requests: PanelRequest[]; openIds: OpenId[] };

export const getPanelHospitals = () => apiRequest<{ isSuperAdmin: boolean; hospitals: PanelHospital[] }>("/panel/hospitals");
export const getPanelPeople = (role: ApiRole, query: PanelQuery) => apiRequest<PanelPeople>(`/panel/people${search({ role, ...query })}`);
export const approvePerson = (person: string) => post(`/panel/people/${id(person)}/approve`);
export const rejectPerson = (person: string) => post(`/panel/people/${id(person)}/reject`);
export const setPersonAccess = (person: string, access: "ON" | "OFF" | "BLOCKED", everywhere = false) =>
  put(`/panel/people/${id(person)}/access`, { access, ...(everywhere ? { everywhere } : {}) });
export const setPersonChat = (person: string, enabled: boolean) => put(`/panel/people/${id(person)}/chat`, { enabled });
export const extendPatientPlan = (person: string, months: number) => post(`/panel/people/${id(person)}/plan`, { months });
export type PersonEdit = Partial<{ firstName: string; lastName: string; fatherName: string; phone: string; shift: string; departmentId: string; specialty: string; experienceYears: number; consultationFee: number }>;
export const editPerson = (person: string, input: PersonEdit) => patch(`/panel/people/${id(person)}`, input);
export const addDoctorHospital = (person: string, organizationId: string) => post(`/panel/people/${id(person)}/hospitals`, { organizationId });
export const removeDoctorHospital = (person: string, organizationId: string) => remove(`/panel/people/${id(person)}/hospitals/${id(organizationId)}`);
export const createMemberId = (input: { role: ApiRole; organizationId: string; firstName: string; lastName: string; email?: string; phone?: string }) =>
  post<{ code: string }>("/panel/ids", input);
export const deleteMemberId = (code: string) => remove(`/panel/ids/${id(code)}`);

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
export const renewPackage = (account: string) => post<{ expiresAt: string }>(`/panel/accounts/${id(account)}/renew`);
export const connectAgency = (agency: string, organizationId: string) => post(`/panel/accounts/${id(agency)}/connections`, { organizationId });
export const disconnectAgency = (agency: string, organizationId: string) => remove(`/panel/accounts/${id(agency)}/connections/${id(organizationId)}`);
export const addDepartment = (organizationId: string, name: string) => post<{ id: string; name: string }>("/panel/departments", { organizationId, name });
export const deleteDepartment = (department: string) => remove(`/panel/departments/${id(department)}`);
