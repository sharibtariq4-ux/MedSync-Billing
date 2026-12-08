// Website › shared logic (lib)
// What it does: Talks to the API about cases, case workflows and custom reports.
import { apiRequest } from "./api-client";

const id = encodeURIComponent;
const send = <T,>(path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body: unknown = {}) => apiRequest<T>(path, { method, body: JSON.stringify(body) });

/* ---------- Cases ---------- */

export type CasePriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type CaseStatus = "OPEN" | "ON_HOLD" | "CLOSED";
export type CaseTypeOption = { key: string; label: string; clinical: boolean };
export type CaseWorkflow = { id: string; name: string; type: string; active: boolean; steps: Array<{ title: string; dueDays: number }> };
export type CaseOptions = {
  types: CaseTypeOption[];
  allTypes: CaseTypeOption[];
  staff: Array<{ id: string; name: string; clinical: boolean }>;
  workflows: CaseWorkflow[];
  canManageWorkflows: boolean;
};
type CaseBase = {
  id: string;
  number: string;
  type: string;
  typeLabel: string;
  title: string;
  priority: CasePriority;
  status: CaseStatus;
  dueDate: string | null;
  owner: { id: string; name: string };
  patient: { id: string; firstName: string; lastName: string };
  createdAt: string;
  closedAt: string | null;
};
export type CaseSummary = CaseBase & { stepsDone: number; stepsTotal: number; nextStep: { title: string; dueDate: string | null } | null; overdue: boolean };
export type CaseStep = { id: string; title: string; status: "OPEN" | "DONE" | "SKIPPED"; dueDate: string | null; completedAt: string | null; completedBy: string | null; overdue: boolean };
export type CaseDetail = CaseBase & {
  summary: string | null;
  outcome: string | null;
  createdBy: string;
  steps: CaseStep[];
  notes: Array<{ id: string; body: string; kind: "NOTE" | "CHANGE"; author: string; createdAt: string }>;
};

export const getCaseOptions = () => apiRequest<CaseOptions>("/cases/options");
export const listCases = (query: { status?: string; mine?: boolean; type?: string; patientId?: string; after?: string }) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, String(value));
  return apiRequest<CaseSummary[]>(`/cases?${params.toString()}`);
};
export const getCase = (caseId: string) => apiRequest<CaseDetail>(`/cases/${id(caseId)}`);
export const createCase = (input: { patientId: string; type: string; title: string; summary?: string; priority?: string; ownerId: string; dueDate?: string; workflowId?: string }) =>
  send<CaseDetail>("/cases", "POST", input);
export const updateCase = (caseId: string, input: { title?: string; summary?: string; priority?: string; ownerId?: string; dueDate?: string; status?: CaseStatus; outcome?: string }) =>
  send<CaseDetail>(`/cases/${id(caseId)}`, "PATCH", input);
export const addCaseStep = (caseId: string, input: { title: string; dueDate?: string }) => send<CaseDetail>(`/cases/${id(caseId)}/steps`, "POST", input);
export const setCaseStep = (caseId: string, stepId: string, status: CaseStep["status"]) => send<CaseDetail>(`/cases/${id(caseId)}/steps/${id(stepId)}`, "POST", { status });
export const addCaseNote = (caseId: string, body: string) => send<CaseDetail>(`/cases/${id(caseId)}/notes`, "POST", { body });
export const saveCaseWorkflow = (workflowId: string | null, input: Omit<CaseWorkflow, "id">) =>
  send<CaseOptions>(workflowId ? `/cases/workflows/${id(workflowId)}` : "/cases/workflows", workflowId ? "PUT" : "POST", input);

/* ---------- Custom reports ---------- */

export type ReportOperator = "is" | "is_not" | "contains" | "at_least" | "at_most";
export type ReportPeriod = "LAST_7_DAYS" | "LAST_30_DAYS" | "THIS_MONTH" | "LAST_MONTH" | "THIS_YEAR" | "CUSTOM";
export type ReportReminder = "NONE" | "WEEKLY" | "MONTHLY";
export type ReportConfig = {
  columns: string[];
  filters: Array<{ column: string; operator: ReportOperator; value: string }>;
  groupBy?: string;
  period: ReportPeriod;
  from?: string;
  to?: string;
};
export type ReportColumn = { key: string; label: string; kind: "text" | "date" | "money" };
export type ReportDataset = { key: string; label: string; dateLabel: string; columns: ReportColumn[] };
export type SavedReport = { id: string; name: string; dataset: string; config: ReportConfig; reminder: ReportReminder };
export type ReportOptions = { datasets: ReportDataset[]; saved: SavedReport[] };
export type ReportResult = {
  from: string;
  to: string;
  count: number;
  totals: Record<string, string>;
  groups: Array<{ value: string; count: number; totals: Record<string, string> }> | null;
  rows: Array<Record<string, string | null>>;
};

export const getReportOptions = () => apiRequest<ReportOptions>("/custom-reports");
export const runReport = (dataset: string, config: ReportConfig) => send<ReportResult>("/custom-reports/run", "POST", { dataset, config });
export const saveReport = (reportId: string | null, input: Omit<SavedReport, "id">) =>
  send<ReportOptions>(reportId ? `/custom-reports/${id(reportId)}` : "/custom-reports", reportId ? "PUT" : "POST", input);
export const deleteReport = (reportId: string) => send<ReportOptions>(`/custom-reports/${id(reportId)}`, "DELETE");
