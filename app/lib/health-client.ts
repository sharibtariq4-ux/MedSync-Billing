// Website › shared logic (lib)
// What it does: Talks to the API about the structured health record and lab orders, and warns about unsafe combinations.
import { apiDownload, ApiError, apiRequest } from "./api-client";

const id = encodeURIComponent;
const send = <T,>(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown = {}) => apiRequest<T>(path, { method, body: JSON.stringify(body) });

/* ---------- Health record ---------- */

export type ItemKind = "ALLERGY" | "MEDICATION" | "PROBLEM" | "IMMUNIZATION";
export type HealthItem = {
  id: string;
  kind: ItemKind;
  name: string;
  status: "ACTIVE" | "INACTIVE" | "RESOLVED" | "COMPLETED" | "ENTERED_IN_ERROR";
  code: string | null;
  severity: "MILD" | "MODERATE" | "SEVERE" | null;
  reaction: string | null;
  dose: string | null;
  route: string | null;
  frequency: string | null;
  prescriber: string | null;
  lotNumber: string | null;
  manufacturer: string | null;
  site: string | null;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
};
export type HealthItemInput = Partial<Omit<HealthItem, "id" | "severity">> & { severity?: string | null; confirmWarnings?: boolean };

export const listHealthItems = (patientId: string) => apiRequest<HealthItem[]>(`/patients/${id(patientId)}/health-items`);
export const saveHealthItem = (patientId: string, itemId: string | null, input: HealthItemInput) =>
  send<HealthItem>(`/patients/${id(patientId)}/health-items${itemId ? `/${id(itemId)}` : ""}`, itemId ? "PATCH" : "POST", input);

/** The safety prompts to confirm, when that's why a save was refused. */
export function safetyWarnings(error: unknown): string[] | null {
  return error instanceof ApiError && error.code === "SAFETY_WARNINGS" && Array.isArray(error.data?.warnings) ? (error.data.warnings as string[]) : null;
}

export type LabFlag = "NORMAL" | "LOW" | "HIGH" | "ABNORMAL";
export type LabResult = { name: string; value: string; unit: string; range: string; flag: LabFlag };
export type LabOrder = {
  id: string;
  labName: string | null;
  tests: string[];
  diagnosisCodes: string[];
  instructions: string | null;
  status: "ORDERED" | "COLLECTED" | "RESULTED" | "REVIEWED" | "CANCELLED";
  results: LabResult[];
  resultedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  sharedWithPatient: boolean;
  cancelReason: string | null;
  createdAt: string;
};
export const listLabs = (patientId: string) => apiRequest<LabOrder[]>(`/patients/${id(patientId)}/labs`);
export const createLab = (patientId: string, input: { tests: string[]; labName?: string; diagnosisCodes?: string[]; instructions?: string }) =>
  send<LabOrder>(`/patients/${id(patientId)}/labs`, "POST", input);
export const collectLab = (labId: string) => send<LabOrder>(`/labs/${id(labId)}/collect`, "POST");
export const saveLabResults = (labId: string, results: LabResult[]) => send<LabOrder>(`/labs/${id(labId)}/results`, "POST", { results });
export const reviewLab = (labId: string, input: { note?: string; share: boolean }) => send<LabOrder>(`/labs/${id(labId)}/review`, "POST", input);
export const shareLab = (labId: string, share: boolean) => send<LabOrder>(`/labs/${id(labId)}/share`, "POST", { share });
export const cancelLab = (labId: string, reason: string) => send<LabOrder>(`/labs/${id(labId)}/cancel`, "POST", { reason });

/** Saves the record (FHIR R4 JSON) to the user's computer. Without a patient, it's the signed-in patient's own. */
export async function downloadHealthRecord(patientId?: string) {
  const { blob, filename } = await apiDownload(patientId ? `/patients/${id(patientId)}/record-download` : "/portal/health-record/download");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/* ---------- The patient's own record ---------- */

export type MyDetails = {
  phone: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
  smsOptIn: boolean;
};
export type MyHealthRecord = {
  patient: MyDetails & {
    id: string; firstName: string; lastName: string; dateOfBirth: string | null; email: string | null;
    allergies: string | null; medications: string | null; medicalHistory: string | null;
  };
  items: HealthItem[];
  labs: LabOrder[];
};
export const getMyHealthRecord = () => apiRequest<MyHealthRecord>("/portal/health-record");
export const updateMyDetails = (input: Partial<{ [Key in keyof MyDetails]: Key extends "smsOptIn" ? boolean : string }>) =>
  send<MyHealthRecord>("/portal/health-record/details", "PATCH", input);

/* ---------- Disclosures ---------- */

export type Disclosure = {
  id: string;
  disclosedOn: string;
  recipient: string;
  recipientAddress: string | null;
  purpose: string;
  description: string;
  voidReason: string | null;
  voidedAt: string | null;
};
export const listDisclosures = (patientId: string) => apiRequest<Disclosure[]>(`/patients/${id(patientId)}/disclosures`);
export const addDisclosure = (patientId: string, input: { disclosedOn: string; recipient: string; recipientAddress?: string; purpose: string; description: string }) =>
  send<Disclosure[]>(`/patients/${id(patientId)}/disclosures`, "POST", input);
export const voidDisclosure = (disclosureId: string, reason: string) => send<Disclosure[]>(`/disclosures/${id(disclosureId)}/void`, "POST", { reason });

/* ---------- Merging duplicate charts ---------- */

type MergeChart = { id: string; name: string; dateOfBirth: string | null; email: string | null; phone: string | null; hasPortal: boolean };
export type MergePreview = { keep: MergeChart; duplicate: MergeChart; blockers: string[]; moves: Array<{ label: string; count: number }>; movesPortal: boolean };
export const previewMerge = (keepId: string, duplicateId: string) => apiRequest<MergePreview>(`/data/merge-preview?keep=${id(keepId)}&duplicate=${id(duplicateId)}`);
export const mergePatients = (keepId: string, duplicateId: string) => send<{ patientId: string; recordsMoved: number }>("/data/merge", "POST", { keepId, duplicateId });

/* ---------- Online card payments (staff) and account keys ---------- */

export type OnlinePayment = { id: string; amount: string; returned: string; refundable: string; disputeStatus: string | null; paidAt: string | null; canRefund: boolean };
export const listOnlinePayments = (where: { paymentId: string } | { saleId: string }) =>
  apiRequest<OnlinePayment[]>(`/online-payments?${new URLSearchParams(where).toString()}`);
export const refundOnlinePayment = (paymentId: string, amount: number) => send<OnlinePayment>(`/online-payments/${id(paymentId)}/refund`, "POST", { amount });

export const saveStripeKeys = (input: { secretKey: string; webhookSecret: string }) => send<{ saved: true }>("/integrations/keys/stripe", "POST", input);
export const saveTwilioKeys = (input: { accountSid: string; authToken: string; messagingServiceSid?: string; fromNumber?: string }) =>
  send<{ saved: true }>("/integrations/keys/twilio", "POST", input);
export const removeKeys = (provider: "stripe" | "twilio") => send<{ removed: true }>(`/integrations/keys/${provider}`, "DELETE");

/* ---------- Saved card and autopay (patients) ---------- */

export type AutopayTarget = "PLAN" | "MEMBERSHIP";
export type Autopay = {
  available: boolean;
  card: { brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null } | null;
  plans: Array<{ id: string; installmentAmount: string; frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY"; remaining: string; nextDue: { date: string; amount: string } | null; autopay: boolean }>;
  memberships: Array<{ id: string; name: string; price: string; nextDueAt: string | null; autopay: boolean }>;
};
export const getAutopay = () => apiRequest<Autopay>("/portal/autopay");
export const setAutopay = (input: { target: AutopayTarget; id: string; enabled: boolean }) => send<Autopay>("/portal/autopay", "POST", input);
export const startSavingCard = () => send<{ url: string }>("/portal/autopay/card", "POST");
export const removeSavedCard = () => send<Autopay>("/portal/autopay/card", "DELETE");
