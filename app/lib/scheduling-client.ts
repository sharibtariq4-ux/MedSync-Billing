// Website › shared logic (lib)
// What it does: Talks to the API about booking rules, kiosks and calendar links.
import { apiRequest } from "./api-client";
import type { VisitType } from "./api-client";

/* Stage 7g: booking rules, add-ons, kiosks, calendar links, attendance. */

export type VisitTypeRule = {
  onlineBookable: boolean;
  minutes: number | null;
  bufferMinutes: number;
  minNoticeHours: number;
  maxPerDay: number | null;
  color: string;
};
export type AddOn = { id: string; name: string; minutes: number; price: string | null };
export type StaffSchedulingSettings = {
  rules: Record<VisitType, VisitTypeRule>;
  addOns: AddOn[];
  onlineBookingDays: number;
  idleTimeoutMinutes: number;
  /** Missed-visit fees (null = off) and the late-cancellation window. */
  missedVisitFees: { noShow: string | null; lateCancel: string | null; lateCancelHours: number };
  canManage: boolean;
};
export type PatientSchedulingSettings = {
  visitTypes: Array<{ type: VisitType; minutes: number | null; minNoticeHours: number }>;
  addOns: Array<{ id: string; name: string; minutes: number }>;
  onlineBookingDays: number;
};

export const getSchedulingSettings = <T extends StaffSchedulingSettings | PatientSchedulingSettings = StaffSchedulingSettings>() =>
  apiRequest<T>("/scheduling-settings");
export const updateSchedulingSettings = (input: {
  rules?: Partial<Record<VisitType, Partial<VisitTypeRule>>>;
  addOns?: Array<Partial<AddOn>>;
  onlineBookingDays?: number;
  idleTimeoutMinutes?: number;
  noShowFee?: number | null;
  lateCancelFee?: number | null;
}) => apiRequest<StaffSchedulingSettings>("/scheduling-settings", { method: "PATCH", body: JSON.stringify(input) });

let feePolicy: Promise<StaffSchedulingSettings["missedVisitFees"] | null> | null = null;
/** The practice's missed-visit fees, fetched once per page load (staff only). */
export function getMissedVisitFees() {
  feePolicy ??= getSchedulingSettings()
    .then((settings) => settings.missedVisitFees ?? null)
    .catch(() => {
      feePolicy = null;
      return null;
    });
  return feePolicy;
}

export type Attendance = {
  completed: number;
  noShows: number;
  noShowsLastYear: number;
  cancellations: number;
  lateCancellations: number;
  lastNoShowAt: string | null;
  noShowRate: number;
};
export const getAttendance = (patientId: string) => apiRequest<Attendance>(`/appointments/attendance/${encodeURIComponent(patientId)}`);

export type KioskDevice = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
export const listKiosks = () => apiRequest<KioskDevice[]>("/kiosk-devices");
export const createKiosk = (name: string) => apiRequest<{ id: string; name: string; token: string }>("/kiosk-devices", { method: "POST", body: JSON.stringify({ name }) });
export const revokeKiosk = (id: string) => apiRequest<{ revoked: true }>(`/kiosk-devices/${encodeURIComponent(id)}`, { method: "DELETE" });

export const getCalendarFeed = () => apiRequest<{ active: boolean; createdAt: string | null; lastUsedAt: string | null }>("/calendar-feed");
export const rotateCalendarFeed = () => apiRequest<{ token: string }>("/calendar-feed", { method: "POST" });
export const deleteCalendarFeed = () => apiRequest<{ removed: true }>("/calendar-feed", { method: "DELETE" });

/** Calls made by the kiosk page, which has no signed-in session: the device token is the credential. */
async function kioskFetch<T>(path: string, token: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "x-kiosk-token": token },
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : Array.isArray(data.message) ? data.message[0] : "Something went wrong. Please see the front desk.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data as T;
}
export const kioskInfo = (token: string) => kioskFetch<{ practice: string }>("/kiosk/info", token);
export const kioskCheckIn = (token: string, input: { lastName: string; dateOfBirth: string }) =>
  kioskFetch<{ firstName: string; alreadyCheckedIn: boolean; time: string | null; provider: string | null; formsOutstanding: number }>("/kiosk/check-in", token, input);
