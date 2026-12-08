// Website › shared logic (lib)
// What it does: Talks to the API about saved phrases and family profiles.
import { apiRequest } from "./api-client";

/* Stage 7h: saved note phrases and family profiles. */

export type NotePhrase = { id: string; shortcut: string; title: string; body: string; shared: boolean; updatedAt: string };
export type StarterPhrase = { shortcut: string; title: string; body: string };
export type PhraseInput = { shortcut?: string; title?: string; body?: string; shared?: boolean };

export const listNotePhrases = () => apiRequest<{ phrases: NotePhrase[]; starters: StarterPhrase[] }>("/note-phrases");
export const createNotePhrase = (input: PhraseInput) => apiRequest<{ id: string }>("/note-phrases", { method: "POST", body: JSON.stringify(input) });
export const updateNotePhrase = (id: string, input: PhraseInput) =>
  apiRequest<{ id: string }>(`/note-phrases/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const deleteNotePhrase = (id: string) => apiRequest<{ removed: true }>(`/note-phrases/${encodeURIComponent(id)}`, { method: "DELETE" });

/** Smart fields a phrase can contain; the editor fills them from the encounter. */
export const SMART_FIELDS: Array<{ token: string; label: string }> = [
  { token: "{patient.name}", label: "Patient's full name" },
  { token: "{patient.firstName}", label: "First name" },
  { token: "{patient.age}", label: "Age in years" },
  { token: "{patient.sex}", label: "Sex" },
  { token: "{patient.dob}", label: "Date of birth" },
  { token: "{patient.allergies}", label: "Allergies on file" },
  { token: "{provider.name}", label: "Clinician" },
  { token: "{visit.date}", label: "Visit date" },
  { token: "{visit.type}", label: "Visit type" },
  { token: "{today}", label: "Today's date" },
  { token: "{vitals}", label: "This visit's vital signs" },
  { token: "***", label: "A blank you must fill before signing" },
];

export type SmartContext = {
  patient: { firstName: string; lastName: string; dateOfBirth: string | null; sex: string | null; allergies?: string | null };
  providerName: string;
  visitDate: string;
  visitType: string | null;
  /** One-line vitals summary for this visit, if recorded. */
  vitals?: string;
};

function age(dateOfBirth: string | null): string {
  if (!dateOfBirth) return "***";
  const dob = new Date(dateOfBirth);
  const now = new Date();
  let years = now.getUTCFullYear() - dob.getUTCFullYear();
  if (now.getUTCMonth() < dob.getUTCMonth() || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate())) years -= 1;
  return String(years);
}

/** Fills smart fields. Unknown values become *** so the clinician has to complete them. */
export function fillSmartFields(text: string, context: SmartContext): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const values: Record<string, string> = {
    "patient.name": `${context.patient.firstName} ${context.patient.lastName}`,
    "patient.firstName": context.patient.firstName,
    "patient.lastName": context.patient.lastName,
    "patient.age": age(context.patient.dateOfBirth),
    "patient.sex": context.patient.sex?.toLowerCase() || "***",
    "patient.dob": context.patient.dateOfBirth ? day(context.patient.dateOfBirth) : "***",
    "patient.allergies": context.patient.allergies?.trim() || "none recorded",
    "provider.name": context.providerName,
    "visit.date": new Date(context.visitDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    "visit.type": context.visitType ?? "visit",
    today: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    vitals: context.vitals?.trim() || "***",
  };
  return text.replace(/\{([a-zA-Z.]+)\}/g, (match, key: string) => values[key] ?? match);
}

/* ---------- Family profiles ---------- */

export type FamilyLink = {
  id: string;
  direction: "member" | "guardian";
  relationship: string;
  relationshipLabel: string;
  portalAccess: boolean;
  other: { id: string; name: string; dateOfBirth: string | null; status: string; hasPortal: boolean };
};
export type FamilyLinkInput = {
  memberId?: string;
  newMember?: { firstName: string; lastName?: string; dateOfBirth?: string; sex?: string };
  relationship: string;
  portalAccess: boolean;
};

export const listFamily = (patientId: string) =>
  apiRequest<{ links: FamilyLink[]; relationships: Array<{ code: string; label: string }> }>(`/patients/${encodeURIComponent(patientId)}/family`);
export const addFamilyMember = (patientId: string, input: FamilyLinkInput) =>
  apiRequest<{ id: string; memberId: string; created: boolean }>(`/patients/${encodeURIComponent(patientId)}/family`, { method: "POST", body: JSON.stringify(input) });
export const updateFamilyLink = (id: string, input: { relationship?: string; portalAccess?: boolean }) =>
  apiRequest<{ id: string }>(`/family-links/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const removeFamilyLink = (id: string) => apiRequest<{ removed: true }>(`/family-links/${encodeURIComponent(id)}`, { method: "DELETE" });

export type MyFamily = {
  self: { id: string; name: string } | null;
  members: Array<{ id: string; name: string; firstName: string; dateOfBirth: string | null; relationship: string; relationshipLabel: string }>;
};
export const getMyFamily = () => apiRequest<MyFamily>("/portal/family");
