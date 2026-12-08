// Admin portal › Login Activity · route /dashboard/admin/login-activity
// Page: Every successful sign-in to this hospital, newest first.
"use client";

import { useEffect, useState } from "react";
import { Lock, Mail, MailX } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getLoginActivity, markLoginActivitySeen, type LoginActivityRow } from "@/app/lib/accounts-client";
import { ApiError } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTime } from "@/app/lib/labels";
import { useT } from "@/app/lib/language";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import { zonedDayRange } from "@/app/lib/zoned-time";
import { LOGIN_SEEN_EVENT } from "@/app/_portals/Shell/Sidebar";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

const ROLES: ApiRole[] = ["ADMIN", "DOCTOR", "BILLING_SPECIALIST", "RECEPTIONIST", "PATIENT"];

/** Every successful sign-in to this hospital, newest first. Each one was also emailed to the hospital email. */
export default function LoginActivityPage() {
  const t = useT();
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const [role, setRole] = useState<"" | ApiRole>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [state, setState] = useState<{ key: string; rows: LoginActivityRow[]; unread: number; everyHospital: boolean } | null>(null);
  const [error, setError] = useState<{ key: string; text: string; locked: boolean } | null>(null);
  const [more, setMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const query = {
    ...(role ? { role } : {}),
    ...(from ? { from: zonedDayRange(from, timeZone).start.toISOString() } : {}),
    ...(to ? { to: zonedDayRange(to, timeZone).end.toISOString() } : {}),
  };
  const key = JSON.stringify(query);

  useEffect(() => {
    let cancelled = false;
    const filters = JSON.parse(key) as typeof query;
    getLoginActivity(filters)
      .then((result) => {
        if (cancelled) return;
        setState({ key, rows: result.rows, unread: result.unread, everyHospital: Boolean(result.everyHospital) });
        setMore(result.rows.length >= 200);
        // Opening the page marks everything read; the rows keep their "New" label until the next visit.
        void markLoginActivitySeen().then(() => window.dispatchEvent(new Event(LOGIN_SEEN_EVENT))).catch(() => undefined);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError({ key, text: loadError instanceof Error ? loadError.message : "Login activity couldn't be loaded.", locked: loadError instanceof ApiError && loadError.code === "FEATURE_LOCKED" });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  async function loadMore() {
    if (!state?.rows.length) return;
    setMoreBusy(true);
    try {
      const result = await getLoginActivity({ ...query, after: state.rows[state.rows.length - 1].id });
      setState({ ...state, rows: [...state.rows, ...result.rows] });
      setMore(result.rows.length >= 200);
    } finally {
      setMoreBusy(false);
    }
  }

  const current = state?.key === key ? state : null;
  const failed = error?.key === key ? error : null;
  // The Super Admin in their own workspace: every hospital's sign-ins.
  const everyHospital = Boolean(state?.everyHospital);
  return (
    <AdminSectionPage
      title={t("Login Activity")}
      description={everyHospital
        ? t("Every successful sign-in to every hospital, newest first. Each one is also emailed to you.")
        : t("Every sign-in to this hospital, newest first. Each one is also emailed to the hospital email.")}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-semibold text-ink">{t("Role")}
            <select className={`${fieldControlClass} mt-1.5 sm:w-48`} value={role} onChange={(event) => setRole(event.target.value as "" | ApiRole)}>
              <option value="">{t("All")}</option>
              {ROLES.map((row) => <option key={row} value={row}>{t(ROLE_LABELS[row])}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-ink">{t("From")}
            <input type="date" className={`${fieldControlClass} mt-1.5`} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="text-sm font-semibold text-ink">{t("To")}
            <input type="date" className={`${fieldControlClass} mt-1.5`} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
          </label>
          {(role || from || to) && <Button variant="ghost" onClick={() => { setRole(""); setFrom(""); setTo(""); }}>{t("Clear")}</Button>}
        </div>

        {failed ? (
          failed.locked
            ? <Alert tone="warning"><span className="inline-flex items-center gap-2"><Lock className="size-4" aria-hidden="true" /> {failed.text}</span></Alert>
            : <Alert tone="error">{failed.text}</Alert>
        ) : !current ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !current.rows.length ? (
          <EmptyState title={t("No sign-ins yet.")} description={t("Each sign-in shows here, and is emailed to the hospital email.")} />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full min-w-180 text-left text-sm">
              <thead className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-3">{t("Who")}</th>
                  {everyHospital && <th scope="col" className="px-4 py-3">{t("Hospital")}</th>}
                  <th scope="col" className="px-4 py-3">{t("Role")}</th>
                  <th scope="col" className="px-4 py-3">{t("Time")}</th>
                  <th scope="col" className="px-4 py-3">{t("Device")}</th>
                  <th scope="col" className="px-4 py-3">{t("Email")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {current.rows.map((row) => (
                  <tr key={row.id} data-login-row className={row.unread ? "bg-brand-blue/5" : undefined}>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-ink" dir="auto">{row.name}</span>
                      {row.unread && <span className="ms-2"><StatusBadge tone="info">{t("New")}</StatusBadge></span>}
                      {row.memberCode && <span className="block font-mono text-xs text-brand-blue" dir="ltr">{row.memberCode}</span>}
                    </td>
                    {everyHospital && (
                      <td className="px-4 py-3 text-ink">
                        <span dir="auto">{row.hospital?.name}</span>
                        {row.hospital?.code && <span className="block font-mono text-xs text-ink-muted" dir="ltr">{row.hospital.code}</span>}
                      </td>
                    )}
                    <td className="px-4 py-3 text-ink">{t(ROLE_LABELS[row.role])}</td>
                    <td className="px-4 py-3 text-ink" dir="ltr">{formatDateTime(row.createdAt)}</td>
                    <td className="px-4 py-3 text-ink-muted">{row.device}{row.ipAddress && <span className="block text-xs" dir="ltr">{row.ipAddress}</span>}</td>
                    <td className="px-4 py-3">
                      {(everyHospital ? row.ownerEmailed : row.emailed)
                        ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><Mail className="size-4" aria-hidden="true" /> {t("Sent")}</span>
                        : <span className="inline-flex items-center gap-1 text-xs text-ink-muted" title={t("Not sent: check the email settings.")}><MailX className="size-4" aria-hidden="true" /> {t("Not sent")}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {current && more && <Button variant="secondary" loading={moreBusy} onClick={() => void loadMore()}>{t("Load older")}</Button>}
      </div>
    </AdminSectionPage>
  );
}
