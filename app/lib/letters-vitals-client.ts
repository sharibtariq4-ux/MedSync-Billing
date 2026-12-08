// Website › shared logic (lib)
// What it does: Talks to the API about vital signs and patient letters.
import { apiRequest } from "./api-client";

/* Stage 7l: structured vital signs and patient letters. */

/* ---------- Vitals ---------- */

export type VitalsValues = {
  systolic: number | null;
  diastolic: number | null;
  pulse: number | null;
  respiratoryRate: number | null;
  temperatureF: number | null;
  spo2: number | null;
  weightLb: number | null;
  heightIn: number | null;
  painScore: number | null;
};
export type Vitals = VitalsValues & {
  id: string;
  encounterId: string | null;
  recordedAt: string;
  bmi: number | null;
  note: string | null;
  summary: string;
  flags: Array<{ field: string; level: "high" | "low"; message: string }>;
};

export const getEncounterVitals = (encounterId: string) =>
  apiRequest<{ vitals: Vitals | null; editable: boolean }>(`/encounters/${encodeURIComponent(encounterId)}/vitals`);
export const saveEncounterVitals = (encounterId: string, input: Partial<VitalsValues> & { note?: string | null }) =>
  apiRequest<{ vitals: Vitals; editable: boolean }>(`/encounters/${encodeURIComponent(encounterId)}/vitals`, { method: "PUT", body: JSON.stringify(input) });
export const getPatientVitals = (patientId: string) => apiRequest<{ readings: Vitals[] }>(`/patients/${encodeURIComponent(patientId)}/vitals`);

/* ---------- Letters ---------- */

export type LetterTemplate = { id: string; name: string; title: string; body: string; builtIn: boolean };
export type PatientLetter = { id: string; title: string; body: string; sharedWithPatient: boolean; createdAt: string; author: string };
export type PrintableLetter = PatientLetter & {
  date: string;
  patient: { id: string; firstName: string; lastName: string };
  practice: { name: string; streetAddress: string | null; city: string | null; region: string | null; postalCode: string | null; phone: string | null; contactEmail: string | null } | null;
  signer: { fullName: string; specialty: string | null; npi: string | null; qualifications: string | null };
};

export const listLetterTemplates = () => apiRequest<{ templates: LetterTemplate[]; fields: string[] }>("/letter-templates");
export const createLetterTemplate = (input: { name: string; title: string; body: string }) =>
  apiRequest<{ id: string }>("/letter-templates", { method: "POST", body: JSON.stringify(input) });
export const deleteLetterTemplate = (id: string) => apiRequest<{ removed: true }>(`/letter-templates/${encodeURIComponent(id)}`, { method: "DELETE" });
export const draftLetter = (patientId: string, templateId: string) =>
  apiRequest<{ title: string; body: string }>(`/patients/${encodeURIComponent(patientId)}/letters/draft`, { method: "POST", body: JSON.stringify({ templateId }) });
export const listLetters = (patientId: string) => apiRequest<{ letters: PatientLetter[] }>(`/patients/${encodeURIComponent(patientId)}/letters`);
export const createLetter = (patientId: string, input: { title: string; body: string; sharedWithPatient: boolean }) =>
  apiRequest<PatientLetter>(`/patients/${encodeURIComponent(patientId)}/letters`, { method: "POST", body: JSON.stringify(input) });
export const shareLetter = (id: string, sharedWithPatient: boolean) =>
  apiRequest<PatientLetter>(`/letters/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ sharedWithPatient }) });
export const deleteLetter = (id: string) => apiRequest<{ removed: true }>(`/letters/${encodeURIComponent(id)}`, { method: "DELETE" });
export const getPrintableLetter = (id: string) => apiRequest<PrintableLetter>(`/letters/${encodeURIComponent(id)}`);
export const listMyLetters = () => apiRequest<{ letters: Array<{ id: string; title: string; createdAt: string; author: string }> }>("/portal/letters");
export const getMyLetter = (id: string) => apiRequest<PrintableLetter>(`/portal/letters/${encodeURIComponent(id)}`);
