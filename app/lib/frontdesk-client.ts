import { apiRequest } from "./api-client";

/* Stage 16: today's waiting-room queue, online meetings and calls, updates to patients,
 * time-off review, patient export and the medical chart. */

/* ---------- Waiting-room queue ---------- */

export type QueueStatus = "WAITING" | "CALLED" | "IN_SERVICE" | "SERVED" | "REMOVED" | "NO_SHOW";
export type QueueEntry = {
  id: string;
  status: QueueStatus;
  source: "STAFF" | "LINK" | "KIOSK";
  position: number | null;
  ahead: number;
  joinedAt: string;
  calledAt: string | null;
  servedAt: string | null;
  expectedAt: string | null;
  appointmentAt: string | null;
  estimatedMinutes: number | null;
  note: string | null;
  notice: { last: "JOINED" | "NEXT" | "CALLED" | "APPROACHING" | null; at: string | null; inApp: boolean };
  patient: { id: string; name: string; memberCode: string | null };
  provider: { id: string; name: string } | null;
};
export type QueueDay = { date: string; averageMinutes: number | null; counts: Record<QueueStatus, number>; entries: QueueEntry[] };
export type QueuePlace = {
  hospital: string;
  firstName: string;
  memberCode: string | null;
  status: QueueStatus;
  position: number | null;
  ahead: number;
  estimatedMinutes: number | null;
  doctor: string | null;
  expectedAt: string | null;
  joinedAt: string;
  date: string;
};
export type QueueLink = {
  id: string;
  link: string;
  qrDataUrl: string;
  expiresAt: string;
  phoneReady: boolean;
  hospital: string;
  patient: { name: string; memberCode: string | null; hasDateOfBirth: boolean } | null;
  instructions: string[];
};

const send = <T>(path: string, method: string, body?: unknown) => apiRequest<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const getQueue = (date?: string) => apiRequest<QueueDay>(`/queue${date ? `?date=${date}` : ""}`);
export const getMyQueuePlace = () => apiRequest<QueuePlace | null>("/queue/me");
export const addToQueue = (input: { patientId: string; providerId?: string | null; note?: string | null }) => send<QueuePlace>("/queue", "POST", input);
export const updateQueueEntry = (id: string, input: { status?: QueueStatus; note?: string | null; providerId?: string | null }) =>
  send<{ id: string; status: QueueStatus }>(`/queue/${encodeURIComponent(id)}`, "PATCH", input);
export const callNextPatient = (providerId?: string | null) => send<{ id: string; status: QueueStatus }>("/queue/call-next", "POST", providerId === undefined ? {} : { providerId });
export const moveQueueEntry = (id: string, direction: "up" | "down" | "top") => send<{ moved: boolean }>(`/queue/${encodeURIComponent(id)}/move`, "POST", { direction });
export const createQueueLink = (patientId?: string | null) => send<QueueLink>("/queue/links", "POST", patientId ? { patientId } : {});

/** Calls from the patient's own phone: no session, the link's secret is the credential. */
async function publicQueue<T>(path: string, headers: Record<string, string>, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1/queue/public${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : Array.isArray(data.message) ? data.message[0] : "Something went wrong. Please ask the front desk.";
    throw Object.assign(new Error(response.status === 429 ? "Too many tries. Please wait a minute and try again." : message), { status: response.status });
  }
  return data as T;
}
export const queueLinkInfo = (token: string) => publicQueue<{ hospital: string; personal: boolean }>("/link", { "x-queue-link": token });
export const joinQueue = (token: string, input: { lastName: string; dateOfBirth: string; patientId: string }) =>
  publicQueue<QueuePlace & { alreadyInQueue: boolean; statusToken: string | null }>("/join", { "x-queue-link": token }, input);
export const queueStatus = (statusToken: string) => publicQueue<QueuePlace>("/status", { "x-queue-status": statusToken });

/* ---------- Online meetings and calls ---------- */

export type CallMode = "AUDIO" | "VIDEO";
export type Meeting = {
  id: string;
  title: string;
  mode: CallMode;
  kind: "SCHEDULED" | "INSTANT";
  status: "SCHEDULED" | "CANCELLED" | "ENDED";
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  notes: string | null;
  videoProvider: string;
  patient: { id: string; name: string; memberCode: string | null; hasAccount: boolean; phone: string | null } | null;
  doctor: { id: string; name: string; hasAccount: boolean } | null;
  /** Only for the front desk, to share with someone who has no account. */
  joinUrl: string | null;
};
export const listMeetings = (scope: "upcoming" | "past" = "upcoming") => apiRequest<{ provider: string; meetings: Meeting[] }>(`/meetings?scope=${scope}`);
export const scheduleMeeting = (input: { patientId: string; providerId: string; startsAt: string; durationMinutes: number; mode: CallMode; title?: string; notes?: string }) =>
  send<Meeting>("/meetings", "POST", input);
export const startCall = (input: { with: "PATIENT" | "DOCTOR"; patientId?: string; providerId?: string; mode: CallMode }) => send<Meeting>("/meetings/call", "POST", input);
export const joinMeeting = (id: string) => send<{ joinUrl: string; mode: CallMode }>(`/meetings/${encodeURIComponent(id)}/join`, "POST", {});
export const cancelMeeting = (id: string) => send<Meeting>(`/meetings/${encodeURIComponent(id)}/cancel`, "POST", {});

/* ---------- Updates to patients ---------- */

export const sendPatientUpdate = (patientId: string, input: { title: string; message?: string }) =>
  send<{ delivered: boolean; reason?: string }>(`/patients/${encodeURIComponent(patientId)}/updates`, "POST", input);

/* ---------- Time off (managers) ---------- */

export type TimeOffRow = {
  id: string;
  userId: string;
  startDate: string;
  endDate: string;
  kind: string;
  reason: string | null;
  status: "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  days: number;
  decidedBy: string | null;
  person: { id: string; name: string; role: string; roleLabel: string; memberCode: string | null } | null;
};
export const listAllTimeOff = (status?: string) => apiRequest<TimeOffRow[]>(`/time-off/all${status ? `?status=${status}` : ""}`);
export const decideTimeOffWithNote = (id: string, status: "APPROVED" | "DENIED", note?: string) =>
  send<TimeOffRow>(`/time-off/${encodeURIComponent(id)}`, "PATCH", { status, ...(note?.trim() ? { note: note.trim() } : {}) });

/* ---------- Patient export and medical chart ---------- */

export const exportPatients = () => apiRequest<{ columns: string[]; rows: Array<Array<string | number>>; includesInsurance: boolean; includesClinical: boolean }>("/patients/export");

export type ChartEncounter = {
  id: string;
  serviceAt: string;
  status: string;
  codingStatus: string;
  doctor: string;
  chiefComplaint: string | null;
  note: { clinicalNote: string | null; assessment: string | null; plan: string | null } | null;
  diagnoses: Array<{ code: string; display: string; description: string | null; sequence: number; source: string }>;
  procedures: Array<{ code: string; codeSystem: string; description: string; units: number; modifiers: string[] }>;
  claims: Array<{ id: string; claimNumber: string; status: string }>;
};
export type MedicalChart = {
  patient: {
    id: string; memberCode: string | null; firstName: string; lastName: string; dateOfBirth: string | null; sex: string | null; phone: string | null; status: string;
    medicalHistory: string | null; allergies: string | null; medications: string | null;
    policy: { payerName: string; memberId: string | null; groupNumber: string | null; eligibilityStatus: string } | null;
  };
  problems: Array<{ id: string; name: string; status: string; code: string | null; startDate: string | null }>;
  medications: Array<{ id: string; name: string; status: string; dose: string | null; frequency: string | null }>;
  allergies: Array<{ id: string; name: string; status: string; severity: string | null; reaction: string | null }>;
  encounters: ChartEncounter[];
  claims: Array<{ id: string; claimNumber: string; status: string; serviceDate: string; payerName: string | null; encounterId: string | null; total: string }>;
};
export const getMedicalChart = (patientId: string) => apiRequest<MedicalChart>(`/patients/${encodeURIComponent(patientId)}/chart`);

export type DiagnosisSuggestion = { code: string; display: string; description: string; billable: boolean; terminated: boolean; reasons: string[]; mentionedInNote: string[] };
export const getDiagnosisSuggestions = (encounterId: string) =>
  apiRequest<{ suggestions: DiagnosisSuggestion[]; hasNote: boolean; notice: string }>(`/encounters/${encodeURIComponent(encounterId)}/diagnosis-suggestions`);
