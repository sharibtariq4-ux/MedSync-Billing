import { apiRequest } from "./api-client";

/* Stage 7d: locations & rooms, video visits, scores, treatment plans, note templates,
 * reviews, timesheets and patient import. */

export type Location = { id: string; name: string; address: string | null; phone: string | null; active: boolean };
export type Room = { id: string; name: string; kind: "ROOM" | "EQUIPMENT"; locationId: string | null; notes: string | null; active: boolean };

export const listResources = () => apiRequest<{ locations: Location[]; rooms: Room[] }>("/resources");
export const resourceSchedule = (date: string) =>
  apiRequest<Array<{ id: string; startsAt: string; endsAt: string; roomId: string | null; equipmentIds: string[]; patient: { firstName: string; lastName: string }; provider: { fullName: string } }>>(
    `/resources/schedule?date=${date}`,
  );
export const saveLocation = (id: string | null, input: Partial<Omit<Location, "id">>) =>
  apiRequest<Location>(id ? `/locations/${encodeURIComponent(id)}` : "/locations", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });
export const saveRoom = (id: string | null, input: Partial<Omit<Room, "id">>) =>
  apiRequest<Room>(id ? `/rooms/${encodeURIComponent(id)}` : "/rooms", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });

export const getVideoLink = (appointmentId: string) => apiRequest<{ url: string; publicServer: boolean }>(`/appointments/${encodeURIComponent(appointmentId)}/video`);

export type ScoreSeries = { templateId: string; name: string; results: Array<{ id: string; date: string | null; score: number; label: string | null }> };
export const getFormScores = (patientId: string) => apiRequest<ScoreSeries[]>(`/patients/${encodeURIComponent(patientId)}/form-scores`);

export type Goal = { id: string; text: string; status: "OPEN" | "MET" | "DROPPED" };
export type TreatmentPlan = {
  id: string;
  patientId: string;
  providerId: string | null;
  provider: { id: string; fullName: string } | null;
  title: string;
  goals: Goal[];
  plannedVisits: number | null;
  frequency: string | null;
  startDate: string;
  endDate: string | null;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  notes: string | null;
  sharedWithPatient: boolean;
  visitsDone: number;
  /** The patient's own progress notes, newest first. */
  checkIns: Array<{ id: string; progress: number; note: string | null; createdAt: string }>;
  goalsMet: number;
};
export type PlanInput = Partial<Omit<TreatmentPlan, "id" | "provider" | "visitsDone" | "checkIns" | "goalsMet" | "goals">> & { goals?: Array<{ id?: string; text: string; status?: Goal["status"] }> };
export const listTreatmentPlans = (patientId: string) => apiRequest<TreatmentPlan[]>(`/patients/${encodeURIComponent(patientId)}/treatment-plans`);
export const saveTreatmentPlan = (id: string | null, input: PlanInput) =>
  apiRequest<TreatmentPlan>(id ? `/treatment-plans/${encodeURIComponent(id)}` : "/treatment-plans", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });
export const listMyPlans = () => apiRequest<TreatmentPlan[]>("/portal/treatment-plans");
export const addPlanCheckIn = (planId: string, input: { progress: number; note?: string }) =>
  apiRequest<TreatmentPlan[]>(`/portal/treatment-plans/${encodeURIComponent(planId)}/check-ins`, { method: "POST", body: JSON.stringify(input) });

export type NoteTemplate = {
  id: string;
  name: string;
  specialty: string | null;
  chiefComplaint: string | null;
  clinicalNote: string | null;
  assessment: string | null;
  plan: string | null;
  active: boolean;
};
export const listNoteTemplates = () =>
  apiRequest<{ templates: NoteTemplate[]; library: Array<Omit<NoteTemplate, "id" | "specialty" | "active"> & { key: string }> }>("/note-templates");
export const saveNoteTemplate = (id: string | null, input: Partial<Omit<NoteTemplate, "id">> & { fromLibrary?: string }) =>
  apiRequest<NoteTemplate>(id ? `/note-templates/${encodeURIComponent(id)}` : "/note-templates", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });

export type MyReview = { id: string; appointmentId: string; providerName: string | null; visitAt: string | null; rating: number | null; comment: string | null; status: "REQUESTED" | "COMPLETED"; requestedAt: string; staffReply: string | null; repliedAt: string | null };
export const listMyReviews = () => apiRequest<MyReview[]>("/portal/reviews");
export const submitReview = (id: string, rating: number, comment?: string) =>
  apiRequest<{ thanks: true; publicReviewUrl: string | null }>(`/portal/reviews/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ rating, comment }) });
export type ReviewSummary = {
  average: number | null;
  count: number;
  responseRate: number | null;
  distribution: Array<{ stars: number; count: number }>;
  byProvider: Array<{ providerId: string; name: string; average: number | null; count: number }>;
  /** Ratings of 1 or 2 stars that nobody has marked as handled. */
  needsAttention: number;
  recent: Array<{
    id: string; patientId: string; rating: number | null; comment: string | null; completedAt: string | null; provider: string | null;
    staffReply: string | null; repliedAt: string | null; handledAt: string | null;
  }>;
};
export const respondToReview = (id: string, input: { reply?: string; handled?: boolean }) =>
  apiRequest<ReviewSummary>(`/reviews/${encodeURIComponent(id)}/respond`, { method: "POST", body: JSON.stringify(input) });
export const getReviewSummary = () => apiRequest<ReviewSummary>("/reviews/summary");

export type Shift = { id: string; userId: string; clockIn: string; clockOut: string | null; breakMinutes: number; note: string | null; editedById: string | null; hours: number | null };
export const getMyTimesheet = () => apiRequest<{ open: Shift | null; recent: Shift[] }>("/timesheets/me");
export const clockIn = () => apiRequest<Shift>("/timesheets/clock-in", { method: "POST" });
export const clockOut = (breakMinutes: number, note?: string) => apiRequest<Shift>("/timesheets/clock-out", { method: "POST", body: JSON.stringify({ breakMinutes, note }) });
export type TimesheetReport = { from: string; to: string; people: Array<{ user: { id: string; name: string; role: string }; shifts: Shift[]; totalHours: number; openShift: boolean }> };
export const getTimesheetReport = (from: string, to: string) => apiRequest<TimesheetReport>(`/timesheets?from=${from}&to=${to}`);
export const editShift = (id: string, input: { clockIn?: string; clockOut?: string | null; breakMinutes?: number; note?: string | null }) =>
  apiRequest<Shift>(`/timesheets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });

export type ImportPreview = {
  columns: string[];
  total: number;
  ready: number;
  duplicates: number;
  withProblems: number;
  imported: number;
  rows: Array<{ line: number; firstName: string; lastName: string; dateOfBirth: string | null; problems: string[]; duplicate: boolean; payerName: string | null; email: string | null }>;
};
export const importPatients = (csv: string, dryRun: boolean) => apiRequest<ImportPreview>("/patients/import", { method: "POST", body: JSON.stringify({ csv, dryRun }) });

/* ---------- Stage 7e: classes, rota, time off, location report, AI scribe ---------- */

export type GroupSession = {
  id: string;
  providerId: string;
  provider: { id: string; fullName: string } | null;
  title: string;
  description: string | null;
  visitType: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  booked: number;
  spotsLeft: number;
  locationId: string | null;
  roomId: string | null;
  openForPortal: boolean;
  status: "SCHEDULED" | "CANCELLED";
  attendees?: Array<{ appointmentId: string; status: string; patient: { id: string; firstName: string; lastName: string } }>;
  myAppointmentId?: string | null;
};
export const listGroups = (from?: string, to?: string) => {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();
  return apiRequest<GroupSession[]>(`/appointments/groups${query ? `?${query}` : ""}`);
};
export const createGroup = (input: {
  providerId: string; title: string; description?: string; visitType: string; startsAt: string; endsAt: string; capacity: number;
  locationId?: string | null; roomId?: string | null; openForPortal?: boolean; overrideWorkingHours?: boolean;
}) => apiRequest<GroupSession>("/appointments/groups", { method: "POST", body: JSON.stringify(input) });
export const joinGroup = (id: string, patientId?: string) =>
  apiRequest<{ id: string }>(`/appointments/groups/${encodeURIComponent(id)}/join`, { method: "POST", body: JSON.stringify(patientId ? { patientId } : {}) });
export const cancelGroup = (id: string, reason: string) =>
  apiRequest<{ cancelled: number }>(`/appointments/groups/${encodeURIComponent(id)}/cancel`, { method: "POST", body: JSON.stringify({ reason }) });

export type StaffShift = { id: string; userId: string; locationId: string | null; startsAt: string; endsAt: string; note: string | null };
export type TimeOff = { id: string; userId: string; startDate: string; endDate: string; kind: string; reason: string | null; status: "PENDING" | "APPROVED" | "DENIED" | "CANCELLED"; decidedAt: string | null };
export type Rota = { staff: Array<{ id: string; name: string; role: string }>; shifts: StaffShift[]; timeOff: TimeOff[]; canManage: boolean };
export const getRota = (from: string, to: string) => apiRequest<Rota>(`/staff-schedule?from=${from}&to=${to}`);
export const addShift = (input: { userId: string; startsAt: string; endsAt: string; locationId?: string | null; note?: string }) =>
  apiRequest<StaffShift>("/staff-shifts", { method: "POST", body: JSON.stringify(input) });
export const removeShift = (id: string) => apiRequest<{ removed: true }>(`/staff-shifts/${encodeURIComponent(id)}`, { method: "DELETE" });
export const listMyTimeOff = () => apiRequest<TimeOff[]>("/time-off/me");
export const requestTimeOff = (input: { startDate: string; endDate: string; kind: string; reason?: string }) =>
  apiRequest<TimeOff>("/time-off", { method: "POST", body: JSON.stringify(input) });
export const cancelTimeOff = (id: string) => apiRequest<TimeOff>(`/time-off/${encodeURIComponent(id)}/cancel`, { method: "POST" });
export const listPendingTimeOff = () =>
  apiRequest<Array<TimeOff & { person: { id: string; name: string; role: string } | null; bookedVisits: number }>>("/time-off/pending");
export const decideTimeOff = (id: string, status: "APPROVED" | "DENIED") =>
  apiRequest<TimeOff>(`/time-off/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });

export type LocationReport = {
  from: string;
  to: string;
  rows: Array<{ locationId: string | null; name: string; visits: number; completed: number; noShows: number; cancelled: number; noShowRate: number; patientsSeen: number; charges: string | null }>;
};
export const getLocationReport = (from: string, to: string) => apiRequest<LocationReport>(`/reports/locations?from=${from}&to=${to}`);

export type ScribeDraft = { chiefComplaint: string; clinicalNote: string; assessment: string; plan: string; reviewNotes: string[]; model: string };
export const draftNoteWithScribe = (encounterId: string, transcript: string) =>
  apiRequest<ScribeDraft>("/ai/scribe", { method: "POST", body: JSON.stringify({ encounterId, transcript }) });
