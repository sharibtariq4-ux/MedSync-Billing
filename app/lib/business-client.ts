// Website › shared logic (lib)
// What it does: Talks to the API about staff tasks, commissions, referral sources and retention.
import { apiRequest } from "./api-client";

/* Stage 7i: staff tasks, commissions, referral sources and retention. */

/* ---------- Staff tasks ---------- */

export type TaskPriority = "LOW" | "NORMAL" | "HIGH";
export type StaffTask = {
  id: string;
  title: string;
  details: string | null;
  priority: TaskPriority;
  status: "OPEN" | "DONE";
  dueDate: string | null;
  overdue: boolean;
  assignee: { id: string; name: string };
  createdBy: { id: string; name: string };
  patient: { id: string; name: string } | null;
  completedAt: string | null;
  createdAt: string;
  can: { edit: boolean; complete: boolean; delete: boolean };
};
export type TaskInput = {
  title?: string;
  details?: string | null;
  assigneeId?: string;
  patientId?: string | null;
  dueDate?: string | null;
  priority?: TaskPriority;
};
export type TaskAssignee = { id: string; name: string; role: string };

export const PRIORITY_LABELS: Record<TaskPriority, string> = { HIGH: "High", NORMAL: "Normal", LOW: "Low" };

export const listTasks = (scope: "mine" | "created" | "all", status: "OPEN" | "DONE" | "ALL") =>
  apiRequest<{ tasks: StaffTask[]; openAssignedToMe: number; canSeeAll: boolean }>(`/tasks?scope=${scope}&status=${status}`);
export const listPatientTasks = (patientId: string) => apiRequest<{ tasks: StaffTask[] }>(`/patients/${encodeURIComponent(patientId)}/tasks`);
export const listTaskAssignees = () => apiRequest<TaskAssignee[]>("/tasks/assignees");
export const createTask = (input: TaskInput) => apiRequest<StaffTask>("/tasks", { method: "POST", body: JSON.stringify(input) });
export const updateTask = (id: string, input: TaskInput) =>
  apiRequest<StaffTask>(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
export const setTaskStatus = (id: string, status: "OPEN" | "DONE") =>
  apiRequest<StaffTask>(`/tasks/${encodeURIComponent(id)}/status`, { method: "POST", body: JSON.stringify({ status }) });
export const deleteTask = (id: string) => apiRequest<{ deleted: true }>(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });

/* ---------- Commissions ---------- */

export type CompensationPlan = {
  servicePercent: number;
  serviceBasis: "COLLECTED" | "BILLED";
  perVisitAmount: string;
  productPercent: number;
  packagePercent: number;
  updatedAt?: string;
};
export type PlanInput = Omit<CompensationPlan, "perVisitAmount" | "updatedAt"> & { perVisitAmount: number };
export type StaffPlan = { userId: string; name: string; role: string; active: boolean; isProvider: boolean; plan: CompensationPlan | null };
export type EarningsRow = {
  userId: string;
  name: string;
  role: string;
  plan: CompensationPlan | null;
  visits: number;
  billed: string;
  collected: string;
  serviceCommission: string;
  visitPay: string;
  productSales: string;
  productCommission: string;
  packageSales: string;
  packageCommission: string;
  tips: string;
  total: string;
};
export type EarningsReport = {
  from: string;
  to: string;
  rows: EarningsRow[];
  totals: Record<"serviceCommission" | "visitPay" | "productCommission" | "packageCommission" | "tips" | "total", string>;
};

export const listCompensationPlans = () => apiRequest<{ staff: StaffPlan[] }>("/compensation/plans");
export const saveCompensationPlan = (userId: string, input: PlanInput) =>
  apiRequest<CompensationPlan>(`/compensation/plans/${encodeURIComponent(userId)}`, { method: "PUT", body: JSON.stringify(input) });
export const removeCompensationPlan = (userId: string) =>
  apiRequest<{ removed: true }>(`/compensation/plans/${encodeURIComponent(userId)}`, { method: "DELETE" });
export const getEarningsReport = (from: string, to: string) => apiRequest<EarningsReport>(`/compensation/report?from=${from}&to=${to}`);
export const getMyEarnings = (from: string, to: string) =>
  apiRequest<{ from: string; to: string; hasPlan: boolean; row: EarningsRow | null }>(`/compensation/me?from=${from}&to=${to}`);

/* ---------- Referral sources and growth ---------- */

export type ReferralSources = { sources: string[]; custom: boolean; defaults: string[] };
export type ReferralReport = {
  from: string;
  to: string;
  showRevenue: boolean;
  totalNewPatients: number;
  recorded: number;
  rows: Array<{ source: string; patients: number; share: number; seen: number; revenue: string | null; revenuePerPatient: string | null }>;
  topReferrers: Array<{ name: string; source: string; patients: number }>;
};
export type RetentionSummary = {
  newPatients: number;
  returned: number;
  returnRate: number;
  returnedWithin30: number;
  returnedWithin90: number;
  bookedToReturn: number;
  averageVisits: number;
  medianDaysToReturn: number | null;
};
export type RetentionReport = {
  from: string;
  to: string;
  lapsedDays: number;
  overall: RetentionSummary;
  providers: Array<RetentionSummary & { providerId: string; name: string }>;
  lapsed: Array<{ patientId: string; name: string; phone: string | null; email: string | null; lastVisit: string; daysSince: number; totalVisits: number }>;
  lapsedTotal: number;
};

export const getReferralSources = () => apiRequest<ReferralSources>("/referral-sources");
export const saveReferralSources = (sources: string[]) =>
  apiRequest<ReferralSources>("/referral-sources", { method: "PUT", body: JSON.stringify({ sources }) });
export const getReferralReport = (from: string, to: string) => apiRequest<ReferralReport>(`/reports/referrals?from=${from}&to=${to}`);
export const getRetentionReport = (from: string, to: string, lapsedDays: number) =>
  apiRequest<RetentionReport>(`/reports/retention?from=${from}&to=${to}&lapsedDays=${lapsedDays}`);

/** Local calendar date as YYYY-MM-DD. */
export function localDate(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}
