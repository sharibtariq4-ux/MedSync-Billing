// Website › shared logic (lib)
// What it does: Talks to the API about electronic claims, remittances, prior authorizations, contracts and other billing tools.
import { apiDownload, apiRequest, type Claim, type ClaimAttachment, type ClaimType, type InstitutionalDetails, type InstitutionalInput, type PayerSequence } from "./api-client";

/* Stage 7a: electronic claims (837P), remittances (835), claim forms, prior
 * authorizations, attachments, custom claim rules, patient ledger and superbills. */

type MoneyString = string;

const qs = (values: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
};
const claimPath = (id: string) => `/claims/${encodeURIComponent(id)}`;

export type EdiSettings = {
  ediSubmitterId: string | null;
  ediSubmitterContact: string | null;
  ediSubmitterPhone: string | null;
  ediReceiverId: string | null;
  ediReceiverName: string | null;
  ediProductionMode: boolean;
  ediControlNumber: number;
  configured: boolean;
};

export type EdiReadyClaim = {
  id: string;
  claimNumber: string;
  patient: string;
  payerName: string;
  payerCode: string | null;
  payerSequence: PayerSequence;
  serviceDate: string | null;
  totalCharges: MoneyString;
  claimType: ClaimType;
  problems: string[];
};

export type EdiBatch = {
  id: string;
  controlNumber: number;
  fileName: string;
  claimCount: number;
  totalCharges: MoneyString;
  productionMode: boolean;
  createdAt: string;
};

export type RemittanceSummary = {
  id: string;
  fileName: string;
  payerName: string;
  traceNumber: string;
  paymentMethod: string;
  paymentDate: string;
  totalPaid: MoneyString;
  claimCount: number;
  status: "IMPORTED" | "POSTED" | "DISCARDED";
  paymentId: string | null;
  createdAt: string;
  postedAt: string | null;
};

export type RemittanceLine = {
  claimNumber: string;
  patientName: string | null;
  statusCode: string;
  statusText: string;
  charge: number;
  paid: number;
  adjustment: number;
  adjustmentGroup: string | null;
  adjustmentReason: string | null;
  patientResponsibility: number;
  payerClaimNumber: string | null;
  adjustments: Array<{ group: string; reason: string; amount: number }>;
  claimId: string | null;
  action: "POST" | "DENY" | "SKIP";
  note: string | null;
};

export type Remittance = RemittanceSummary & {
  payerId: string | null;
  payeeName: string | null;
  payeeNpi: string | null;
  providerAdjustments: Array<{ reason: string; reference: string; amount: number }>;
  lines: RemittanceLine[];
  totals: { toPost: number; toDeny: number; skipped: number; paidToPost: MoneyString };
  problems: string[];
};

export type ClaimForm = {
  id: string;
  claimNumber: string;
  payerSequence: PayerSequence;
  frequencyCode: string;
  claimType: ClaimType;
  institutional: (InstitutionalDetails & { typeOfBill: string; inpatient: boolean; facilityLabel: string | null }) | null;
  medicalRecordNumber: string;
  payerClaimNumber: string | null;
  priorAuthNumber: string | null;
  referringProvider: { name: string; npi: string | null; qualifier: string } | null;
  payer: { name: string; payerCode: string | null; address: string | null; type: string | null };
  insured: { memberId: string | null; groupNumber: string | null; planName: string | null; firstName: string; lastName: string; relationship: string; relationshipText: string };
  patient: {
    firstName: string; lastName: string; dateOfBirth: string | null; sex: "M" | "F" | "U";
    address: string | null; city: string | null; region: string | null; postalCode: string | null; phone: string | null;
  };
  otherInsurance: {
    payerName: string; payerCode: string | null; payerSequence: string; memberId: string | null; groupNumber: string | null;
    policyHolder: string | null; relationship: string | null; paidDate: string | null; paid: MoneyString;
    adjustments: Array<{ group: string; reason: string; amount: MoneyString }>;
  } | null;
  diagnoses: Array<{ letter: string; code: string; description: string | null }>;
  lines: Array<{
    lineNumber: number; serviceDate: string; placeOfService: string; codeSystem: string; code: string; modifiers: string[];
    description: string; pointers: string[]; charge: MoneyString; units: number; renderingNpi: string | null;
    renderingTaxonomy: string | null;
    ndc: { code: string; display: string | null; unit: string; quantity: number | null } | null;
    revenueCode: string | null;
  }>;
  totalCharges: MoneyString;
  amountPaid: MoneyString;
  renderingProvider: { name: string; npi: string | null; taxonomy: string | null };
  billingProvider: { name: string; address: string | null; city: string | null; region: string | null; postalCode: string | null; phone: string | null; npi: string | null; taxId: string | null; taxonomy: string | null };
  serviceFacility: { name: string; address: string | null; city: string | null; region: string | null; postalCode: string | null; npi: string | null };
  acceptAssignment: boolean;
  attachments: Array<{ id: string; reportType: string; fileName: string }>;
  /** CMS-1500 boxes kept only for the paper form (10a-d, 11a-b, 14-16, 18-20, 22, 24C, 31, 32). */
  paper?: PaperForm;
  status?: string;
  serviceDate?: string;
  /** Required NUCC boxes that are still empty. */
  problems?: Array<{ box: string; message: string }>;
  /** False once the claim has been sent. */
  editable?: boolean;
};

export type PaperForm = {
  employment?: boolean;
  autoAccident?: boolean;
  autoAccidentState?: string;
  otherAccident?: boolean;
  claimCodes?: string;
  insuredDateOfBirth?: string;
  insuredSex?: "M" | "F" | "";
  otherClaimId?: string;
  currentIllnessDate?: string;
  currentIllnessQualifier?: "431" | "484";
  otherDate?: string;
  otherDateQualifier?: string;
  unableToWorkFrom?: string;
  unableToWorkTo?: string;
  hospitalizedFrom?: string;
  hospitalizedTo?: string;
  additionalInfo?: string;
  outsideLab?: boolean;
  outsideLabCharges?: string;
  resubmissionCode?: "" | "7" | "8";
  originalReference?: string;
  lines?: Record<string, { toDate?: string; emergency?: boolean }>;
  acceptAssignment?: boolean;
  signedDate?: string;
  facility?: { name?: string; address?: string; city?: string; region?: string; postalCode?: string; npi?: string; otherId?: string };
};

export type PriorAuthStatus = "REQUESTED" | "APPROVED" | "DENIED" | "EXPIRED" | "CANCELLED";

export type PriorAuthorization = {
  id: string;
  patientId: string;
  patient: { id: string; firstName: string; lastName: string };
  policyId: string | null;
  payerName: string;
  authNumber: string | null;
  status: PriorAuthStatus;
  serviceCodes: string[];
  diagnosisCodes: string[];
  visitsAuthorized: number | null;
  visitsUsed: number;
  visitsRemaining: number | null;
  startDate: string | null;
  endDate: string | null;
  requestedAt: string;
  decidedAt: string | null;
  notes: string | null;
  alerts: string[];
};

export type PriorAuthInput = {
  patientId?: string;
  policyId?: string | null;
  payerName?: string;
  authNumber?: string | null;
  status?: PriorAuthStatus;
  serviceCodes?: string[];
  diagnosisCodes?: string[];
  visitsAuthorized?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
};

export type ClaimRule = {
  id: string;
  name: string;
  ruleType: string;
  payerId: string | null;
  payerName: string | null;
  serviceCode: string | null;
  value: string | null;
  severity: "error" | "warning";
  message: string | null;
  active: boolean;
};

export type ClaimRuleInput = Partial<Omit<ClaimRule, "id" | "payerName">>;

export type LedgerEntry = {
  date: string;
  type: "CHARGE" | "INSURANCE_PAYMENT" | "ADJUSTMENT" | "PATIENT_PAYMENT" | "REFUND" | "WRITE_OFF";
  description: string;
  claimId: string;
  claimNumber: string;
  reference: string | null;
  amount: MoneyString;
  balance: MoneyString;
};

export type PatientLedger = {
  patient: { id: string; firstName: string; lastName: string; dateOfBirth: string | null };
  entries: LedgerEntry[];
  totals: {
    charges: MoneyString; insurancePayments: MoneyString; adjustments: MoneyString; patientPayments: MoneyString;
    refunds: MoneyString; accountBalance: MoneyString; insuranceBalance: MoneyString; patientBalance: MoneyString;
  };
};

export type Superbill = {
  encounterId: string;
  serviceDate: string;
  status: string;
  visitType: string | null;
  location: string | null;
  practice: { name: string; streetAddress: string | null; city: string | null; region: string | null; postalCode: string | null; phone: string | null; billingNpi: string | null; taxId: string | null };
  provider: { fullName: string; npi: string | null; specialty: string; licenseNumber: string | null };
  patient: {
    id: string; firstName: string; lastName: string; dateOfBirth: string | null; sex: string | null; phone: string | null;
    address: string | null; city: string | null; region: string | null; postalCode: string | null;
    policies: Array<{ payerName: string; planName: string | null; memberId: string | null; groupNumber: string | null; isPrimary: boolean }>;
  };
  diagnoses: Array<{ letter: string; code: string; description: string | null }>;
  procedures: Array<{ codeSystem: string; code: string; description: string; modifiers: string[]; units: number; pointers: string[]; fee: MoneyString | null; total: MoneyString }>;
  total: MoneyString;
};

export const getEdiSettings = () => apiRequest<EdiSettings>("/edi/settings");
export const updateEdiSettings = (input: Partial<Omit<EdiSettings, "configured" | "ediControlNumber">>) =>
  apiRequest<EdiSettings>("/edi/settings", { method: "PUT", body: JSON.stringify(input) });
export const getEdiReadyClaims = () => apiRequest<EdiReadyClaim[]>("/edi/claims-ready");
export const listEdiBatches = () => apiRequest<EdiBatch[]>("/edi/batches");
export const createEdiBatch = (claimIds: string[]) => apiRequest<EdiBatch>("/edi/batches", { method: "POST", body: JSON.stringify({ claimIds }) });
export const downloadEdiBatch = (id: string) => apiDownload(`/edi/batches/${encodeURIComponent(id)}/file`);

export const listRemittances = (after?: string) => apiRequest<RemittanceSummary[]>(`/edi/remittances${qs({ after })}`);
export const getRemittance = (id: string) => apiRequest<Remittance>(`/edi/remittances/${encodeURIComponent(id)}`);
export function importRemittance(file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<Remittance[]>("/edi/remittances", { method: "POST", body: form });
}
export const postRemittance = (id: string) => apiRequest<Remittance>(`/edi/remittances/${encodeURIComponent(id)}/post`, { method: "POST" });
export const discardRemittance = (id: string) => apiRequest<Remittance>(`/edi/remittances/${encodeURIComponent(id)}/discard`, { method: "POST" });

export const getClaimForm = (id: string) => apiRequest<ClaimForm>(`${claimPath(id)}/form`);
/** Saves the CMS-1500 boxes that live only on the paper form; returns the refreshed form. */
export const saveClaimPaperForm = (id: string, boxes: PaperForm) =>
  apiRequest<ClaimForm>(`${claimPath(id)}/form`, { method: "PUT", body: JSON.stringify({ boxes }) });
export const createSecondaryClaim = (id: string, policyId?: string) =>
  apiRequest<Claim>(`${claimPath(id)}/secondary`, { method: "POST", body: JSON.stringify(policyId ? { policyId } : {}) });
export const REFERRING_QUALIFIERS: Record<string, string> = { DN: "Referring provider", DK: "Ordering provider", DQ: "Supervising provider" };
export const NDC_UNITS: Record<string, string> = { UN: "Units", ML: "Milliliters", GR: "Grams", F2: "International units", ME: "Milligrams" };
export const setClaimReferringProvider = (id: string, input: { name: string; npi?: string; qualifier?: string }) =>
  apiRequest<Claim>(`${claimPath(id)}/referring-provider`, { method: "PUT", body: JSON.stringify(input) });
/** Bill on a UB-04 / 837I (institutional) or a CMS-1500 / 837P (professional). */
export const setClaimType = (id: string, input: { claimType: ClaimType } & Partial<InstitutionalInput>) =>
  apiRequest<Claim>(`${claimPath(id)}/claim-type`, { method: "PUT", body: JSON.stringify(input) });

export type InstitutionalCodes = {
  facilityTypes: Record<string, string>;
  admissionTypes: Record<string, string>;
  admissionSources: Record<string, string>;
  patientStatuses: Record<string, string>;
};
let institutionalCodes: Promise<InstitutionalCodes> | null = null;
/** Code lists for the UB-04 fields (cached; they don't change). */
export const getInstitutionalCodes = () => {
  institutionalCodes ??= apiRequest<InstitutionalCodes>("/institutional-codes").catch((error) => {
    institutionalCodes = null;
    throw error;
  });
  return institutionalCodes;
};

export const setClaimPriorAuth = (id: string, priorAuthNumber: string | null) =>
  apiRequest<Claim>(`${claimPath(id)}/prior-auth`, { method: "PUT", body: JSON.stringify({ priorAuthNumber }) });

export const getAttachmentTypes = () => apiRequest<Array<{ code: string; label: string }>>("/claim-attachment-types");
export function uploadClaimAttachment(claimId: string, file: File, reportType: string, description?: string) {
  const form = new FormData();
  form.append("reportType", reportType);
  if (description) form.append("description", description);
  form.append("file", file);
  return apiRequest<ClaimAttachment>(`${claimPath(claimId)}/attachments`, { method: "POST", body: form });
}
export const downloadClaimAttachment = (claimId: string, attachmentId: string) =>
  apiDownload(`${claimPath(claimId)}/attachments/${encodeURIComponent(attachmentId)}`);
export const deleteClaimAttachment = (claimId: string, attachmentId: string) =>
  apiRequest<{ removed: true }>(`${claimPath(claimId)}/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE" });

export const listPriorAuths = (query: { patientId?: string; status?: PriorAuthStatus } = {}) =>
  apiRequest<PriorAuthorization[]>(`/prior-authorizations${qs(query)}`);
export const createPriorAuth = (input: PriorAuthInput) => apiRequest<PriorAuthorization>("/prior-authorizations", { method: "POST", body: JSON.stringify(input) });
export const updatePriorAuth = (id: string, input: PriorAuthInput) =>
  apiRequest<PriorAuthorization>(`/prior-authorizations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });

export const listClaimRules = () => apiRequest<{ rules: ClaimRule[]; types: Array<{ type: string; description: string }> }>("/claim-rules");
export const createClaimRule = (input: ClaimRuleInput) => apiRequest<ClaimRule>("/claim-rules", { method: "POST", body: JSON.stringify(input) });
export const updateClaimRule = (id: string, input: ClaimRuleInput) =>
  apiRequest<ClaimRule>(`/claim-rules/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const deleteClaimRule = (id: string) => apiRequest<{ deleted: true }>(`/claim-rules/${encodeURIComponent(id)}`, { method: "DELETE" });

export const getPatientLedger = (patientId: string) => apiRequest<PatientLedger>(`/patients/${encodeURIComponent(patientId)}/ledger`);
export type SuperbillTemplate = {
  practice: Superbill["practice"];
  fees: Array<{ codeSystem: string; code: string; description: string; amount: MoneyString }>;
  providers: Array<{ fullName: string; npi: string | null }>;
};
export const getSuperbillTemplate = () => apiRequest<SuperbillTemplate>("/superbill-template");
export const getSuperbill = (encounterId: string) => apiRequest<Superbill>(`/encounters/${encodeURIComponent(encounterId)}/superbill`);

/** Saves a downloaded blob through the browser. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const SEQUENCE_LABEL: Record<PayerSequence, string> = { PRIMARY: "Primary", SECONDARY: "Secondary", TERTIARY: "Tertiary" };

/* ---------- Stage 7b: clearinghouse responses, requests, patient account, contracts ---------- */

export type EdiFileKind = "837P" | "837I" | "270" | "276";
export type EdiBatchWithAck = EdiBatch & { kind: EdiFileKind; ackStatus: "ACCEPTED" | "REJECTED" | "PARTIAL" | null; ackAt: string | null };

export type EdiApplied = { reference: string; result: string; applied: boolean; link?: string };
export type EdiImportResult =
  | { kind: "835"; remittances: Remittance[] }
  | { kind: "999" | "277" | "271"; id: string; fileName: string; results: EdiApplied[] };
export type EdiInboundFile = { id: string; kind: string; fileName: string; createdAt: string; results: EdiApplied[] };

export function importClearinghouseFile(file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<EdiImportResult>("/edi/import", { method: "POST", body: form });
}
export const listInboundFiles = (after?: string) => apiRequest<EdiInboundFile[]>(`/edi/inbound${qs({ after })}`);
export const listEdiFiles = (after?: string) => apiRequest<EdiBatchWithAck[]>(`/edi/batches${qs({ after })}`);

export type EligibilityCandidate = {
  policyId: string;
  patientId: string;
  patient: string;
  payerName: string;
  memberId: string | null;
  isPrimary: boolean;
  eligibilityStatus: string;
  visitAt: string;
  problems: string[];
};
export type StatusCandidate = {
  id: string;
  claimNumber: string;
  status: string;
  submittedAt: string | null;
  daysWaiting: number | null;
  payerName: string;
  patient: string;
  billedAmount: MoneyString;
  problems: string[];
};
export type RequestFile = { id: string; kind: "270" | "276"; controlNumber: number; fileName: string; count: number; createdAt: string };

export const getEligibilityCandidates = (days = 7) => apiRequest<EligibilityCandidate[]>(`/edi/eligibility-candidates?days=${days}`);
export const createEligibilityRequests = (ids: string[]) => apiRequest<RequestFile>("/edi/eligibility-requests", { method: "POST", body: JSON.stringify({ ids }) });
export const getStatusCandidates = (days = 21) => apiRequest<StatusCandidate[]>(`/edi/status-candidates?days=${days}`);
export const createStatusRequests = (ids: string[]) => apiRequest<RequestFile>("/edi/status-requests", { method: "POST", body: JSON.stringify({ ids }) });

export type WriteOffReason = "SMALL_BALANCE" | "COURTESY" | "PROMPT_PAY" | "HARDSHIP" | "BAD_DEBT" | "OTHER";
export type PaymentPlan = {
  id: string;
  patient: { id: string; firstName: string; lastName: string };
  totalAmount: MoneyString;
  installmentAmount: MoneyString;
  frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY";
  startDate: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "DEFAULTED";
  notes: string | null;
  paid: MoneyString;
  remaining: MoneyString;
  behind: MoneyString;
  overdue: boolean;
  /** Set when the patient turned autopay on for this plan. */
  autopayCardId: string | null;
  nextDue: { date: string; amount: MoneyString } | null;
  schedule: Array<{ due: string; amount: MoneyString }>;
  createdAt: string;
};
export type PatientAccount = {
  patient: { id: string; firstName: string; lastName: string; collectionsStatus: string | null; collectionsAt: string | null; collectionsAgency: string | null };
  patientBalance: MoneyString;
  openClaims: Array<{ id: string; claimNumber: string; serviceDate: string; balance: MoneyString }>;
  writeOffs: Array<{ id: string; date: string; status: string; reference: string; notes: string | null; amount: MoneyString; reason: WriteOffReason | null; claims: Array<{ id: string; claimNumber: string }> }>;
  plans: PaymentPlan[];
  reasons: Array<{ code: WriteOffReason; label: string }>;
};

export const getPatientAccount = (patientId: string) => apiRequest<PatientAccount>(`/patients/${encodeURIComponent(patientId)}/account`);
export const writeOffBalance = (patientId: string, input: { amount: number; reason: WriteOffReason; claimId?: string; note?: string; sendToCollections?: boolean; agency?: string }) =>
  apiRequest<{ id: string; amount: MoneyString; claims: number }>(`/patients/${encodeURIComponent(patientId)}/write-offs`, { method: "POST", body: JSON.stringify(input) });
export const setCollections = (patientId: string, input: { inCollections: boolean; agency?: string }) =>
  apiRequest<PatientAccount>(`/patients/${encodeURIComponent(patientId)}/collections`, { method: "PUT", body: JSON.stringify(input) });
export const listPaymentPlans = (query: { status?: string; patientId?: string } = {}) => apiRequest<PaymentPlan[]>(`/payment-plans${qs(query)}`);
export const createPaymentPlan = (input: { patientId: string; totalAmount?: number; installmentAmount: number; frequency: PaymentPlan["frequency"]; startDate: string; notes?: string }) =>
  apiRequest<PaymentPlan>("/payment-plans", { method: "POST", body: JSON.stringify(input) });
export const setPaymentPlanStatus = (id: string, status: "CANCELLED" | "DEFAULTED" | "ACTIVE") =>
  apiRequest<PaymentPlan>(`/payment-plans/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });

export type ContractRate = { id: string; payerId: string; codeSystem: string; code: string; allowedAmount: MoneyString };
export type Underpayments = {
  claims: Array<{ id: string; claimNumber: string; status: string; serviceDate: string; payerName: string; patient: string; codes: string[]; expected: MoneyString; allowed: MoneyString; paid: MoneyString; variance: MoneyString }>;
  totalVariance: MoneyString;
  ratesConfigured: boolean;
};
export const listContractRates = (payerId?: string) => apiRequest<ContractRate[]>(`/contract-rates${qs({ payerId })}`);
export const saveContractRates = (payerId: string, rates: Array<{ codeSystem: string; code: string; allowedAmount: number }>) =>
  apiRequest<ContractRate[]>(`/contract-rates/${encodeURIComponent(payerId)}`, { method: "PUT", body: JSON.stringify({ rates }) });
export const seedContractRates = (payerId: string, percent: number) =>
  apiRequest<ContractRate[]>(`/contract-rates/${encodeURIComponent(payerId)}/seed`, { method: "POST", body: JSON.stringify({ percent }) });
export const deleteContractRate = (id: string) => apiRequest<{ deleted: true }>(`/contract-rates/${encodeURIComponent(id)}`, { method: "DELETE" });
export const getUnderpayments = () => apiRequest<Underpayments>("/reports/underpayments");
