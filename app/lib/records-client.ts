import { apiDownload, apiRequest } from "./api-client";

/* Stage 7c: patient documents, intake/consent forms and the waitlist. */

export type PatientDocument = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  categoryLabel: string;
  description: string | null;
  sharedWithPatient: boolean;
  uploadedByPatient: boolean;
  createdAt: string;
};
export type DocumentCategory = { code: string; label: string; clinical?: boolean };

export const listPatientDocuments = (patientId: string) =>
  apiRequest<{ documents: PatientDocument[]; canSeeClinical: boolean; categories: DocumentCategory[] }>(`/patients/${encodeURIComponent(patientId)}/documents`);
export function uploadPatientDocument(patientId: string, file: File, category: string, description: string, sharedWithPatient: boolean) {
  const form = new FormData();
  form.append("category", category);
  if (description) form.append("description", description);
  form.append("sharedWithPatient", String(sharedWithPatient));
  form.append("file", file);
  return apiRequest<PatientDocument>(`/patients/${encodeURIComponent(patientId)}/documents`, { method: "POST", body: form });
}
export const updatePatientDocument = (id: string, input: { category?: string; description?: string | null; sharedWithPatient?: boolean }) =>
  apiRequest<PatientDocument>(`/documents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const deletePatientDocument = (id: string) => apiRequest<{ removed: true }>(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
export const downloadPatientDocument = (id: string) => apiDownload(`/documents/${encodeURIComponent(id)}`);

export const listMyDocuments = () => apiRequest<{ documents: PatientDocument[]; uploadCategories: DocumentCategory[] }>("/portal/documents");
export function uploadMyDocument(file: File, category: string, description: string) {
  const form = new FormData();
  form.append("category", category);
  if (description) form.append("description", description);
  form.append("file", file);
  return apiRequest<PatientDocument>("/portal/documents", { method: "POST", body: form });
}
export const downloadMyDocument = (id: string) => apiDownload(`/portal/documents/${encodeURIComponent(id)}`);

/* ---------- Forms ---------- */

export type FieldType = "heading" | "text" | "textarea" | "yesno" | "choice" | "multichoice" | "date" | "number" | "consent" | "signature";
export type FormField = { id: string; type: FieldType; label: string; required?: boolean; options?: string[]; help?: string; mapsTo?: string };
export type FormKind = "INTAKE" | "CONSENT" | "QUESTIONNAIRE";
export type FormTemplate = {
  id: string;
  name: string;
  description: string | null;
  kind: FormKind;
  fields: FormField[];
  active: boolean;
  autoSend: boolean;
  visitTypes: string[];
  submissions: number;
  updatedAt: string;
};
export type FormsMeta = {
  fieldTypes: FieldType[];
  chartFields: Array<{ key: string; label: string }>;
  kinds: FormKind[];
  library: Array<{ key: string; name: string; description: string; kind: FormKind; fieldCount: number }>;
};
export type FormAnswers = Record<string, string | string[] | boolean | number | null>;
export type FormSubmission = {
  id: string;
  status: "SENT" | "COMPLETED" | "CANCELLED";
  sentAt: string;
  dueAt: string | null;
  completedAt: string | null;
  signatureName: string | null;
  signedAt: string | null;
  appointmentId: string | null;
  templateSnapshot: { name: string; description: string | null; kind: FormKind; fields: FormField[] };
  answers: FormAnswers | null;
  template: { id: string; name: string; kind: FormKind };
  patient: { id: string; firstName: string; lastName: string };
};
export type OutstandingForm = {
  id: string;
  formName: string;
  patient: { id: string; firstName: string; lastName: string; hasPortal: boolean };
  sentAt: string;
  dueAt: string | null;
  overdue: boolean;
};

export const getFormsMeta = () => apiRequest<FormsMeta>("/forms/meta");
export const listFormTemplates = () => apiRequest<FormTemplate[]>("/forms/templates");
export const createFormTemplate = (input: Partial<Omit<FormTemplate, "id" | "submissions" | "updatedAt">> & { fromLibrary?: string }) =>
  apiRequest<FormTemplate>("/forms/templates", { method: "POST", body: JSON.stringify(input) });
export const updateFormTemplate = (id: string, input: Partial<Omit<FormTemplate, "id" | "submissions" | "updatedAt">>) =>
  apiRequest<FormTemplate>(`/forms/templates/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const sendForm = (input: { templateId: string; patientId: string; appointmentId?: string; dueAt?: string }) =>
  apiRequest<FormSubmission>("/forms/send", { method: "POST", body: JSON.stringify(input) });
export const listOutstandingForms = () => apiRequest<OutstandingForm[]>("/forms/outstanding");
export const listPatientForms = (patientId: string) => apiRequest<FormSubmission[]>(`/patients/${encodeURIComponent(patientId)}/forms`);
export const getFormSubmission = (id: string) => apiRequest<FormSubmission>(`/forms/submissions/${encodeURIComponent(id)}`);
export const completeFormAtDesk = (id: string, answers: FormAnswers, signatureName?: string) =>
  apiRequest<FormSubmission>(`/forms/submissions/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify({ answers, signatureName }) });
export const cancelFormSubmission = (id: string) => apiRequest<{ cancelled: true }>(`/forms/submissions/${encodeURIComponent(id)}/cancel`, { method: "POST" });

export const listMyForms = () => apiRequest<FormSubmission[]>("/portal/forms");
export const getMyForm = (id: string) => apiRequest<FormSubmission>(`/portal/forms/${encodeURIComponent(id)}`);
export const submitMyForm = (id: string, answers: FormAnswers, signatureName?: string) =>
  apiRequest<FormSubmission>(`/portal/forms/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ answers, signatureName }) });

/* ---------- Waitlist ---------- */

export type WaitlistEntry = {
  id: string;
  patientId: string;
  patient?: { id: string; firstName: string; lastName: string; phone: string | null; email: string | null };
  providerId: string | null;
  providerName?: string | null;
  visitType: string | null;
  earliestDate: string | null;
  latestDate: string | null;
  preferredTimes: string | null;
  notes: string | null;
  status: "WAITING" | "OFFERED" | "BOOKED" | "REMOVED";
  offeredAt: string | null;
  offeredSlot: string | null;
  createdAt: string;
  waitingDays?: number;
};
export type WaitlistInput = {
  patientId?: string;
  providerId?: string | null;
  visitType?: string | null;
  earliestDate?: string | null;
  latestDate?: string | null;
  preferredTimes?: string | null;
  notes?: string | null;
};

export const listWaitlist = (status?: string) => apiRequest<WaitlistEntry[]>(`/waitlist${status ? `?status=${status}` : ""}`);
export const addToWaitlist = (input: WaitlistInput) => apiRequest<WaitlistEntry>("/waitlist", { method: "POST", body: JSON.stringify(input) });
export const updateWaitlist = (id: string, input: WaitlistInput & { status?: WaitlistEntry["status"]; offeredSlot?: string | null }) =>
  apiRequest<WaitlistEntry>(`/waitlist/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const listMyWaitlist = () => apiRequest<WaitlistEntry[]>("/portal/waitlist");
export const joinWaitlist = (input: WaitlistInput) => apiRequest<WaitlistEntry>("/portal/waitlist", { method: "POST", body: JSON.stringify(input) });
export const leaveWaitlist = (id: string) => apiRequest<{ removed: true }>(`/portal/waitlist/${encodeURIComponent(id)}`, { method: "DELETE" });

/* ---------- Recurring visits ---------- */

export const createAppointmentSeries = (input: {
  patientId: string; providerId: string; startsAt: string; endsAt?: string; visitType: string; reason?: string; location?: string;
  overrideWorkingHours?: boolean; addOnIds?: string[]; frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY"; occurrences: number;
}) => apiRequest<{ seriesId: string; booked: Array<{ id: string; startsAt: string }>; skipped: Array<{ startsAt: string; reason: string }> }>("/appointments/series", {
  method: "POST",
  body: JSON.stringify(input),
});
export const cancelAppointmentSeries = (appointmentId: string, reason: string) =>
  apiRequest<{ cancelled: number }>(`/appointments/${encodeURIComponent(appointmentId)}/cancel-series`, { method: "POST", body: JSON.stringify({ reason }) });
