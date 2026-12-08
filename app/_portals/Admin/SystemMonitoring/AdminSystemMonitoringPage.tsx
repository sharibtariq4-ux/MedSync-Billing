// Admin portal › System Monitoring · route /dashboard/admin/system
// Page: Live health of the API, database, sign-in security and integrations.
"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getSystemStatus, type SystemStatus } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { humanizeAction } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import { Stat, StatGrid } from "@/app/_portals/Shared/components/dashboards/shared";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

function duration(seconds: number) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/** Live health of the API, database, sign-in security and integrations. */
export default function SystemMonitoringPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await getSystemStatus());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "System status could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getSystemStatus()
      .then((result) => !cancelled && setStatus(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "System status could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AdminSectionPage title="System Monitoring" description="How the platform is running right now, from the server's own checks.">
      <div className="mb-6 flex items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{status ? `Checked ${formatDateTimeIn(status.checkedAt, user.organization.timezone)}` : ""}</p>
        <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} loading={loading} onClick={() => void load()}>Refresh</Button>
      </div>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!status ? (
        !error && <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Checking" /></div>
      ) : (
        <div className="space-y-6">
          <StatGrid>
            <Stat label="API" value={status.api.status === "ok" ? "Running" : "Down"} hint={`Up ${duration(status.api.uptimeSeconds)} · ${status.api.environment}`} />
            <Stat label="Database" value={status.database.status === "ok" ? "Connected" : "Unreachable"} hint={status.database.latencyMs !== null ? `${status.database.latencyMs} ms query` : "No response"} tone={status.database.status === "ok" ? undefined : "attention"} />
            <Stat label="Failed sign-ins" value={status.security.failedLogins24h} hint={`${status.security.lockouts24h} lockout${status.security.lockouts24h === 1 ? "" : "s"} · last 24 hours`} tone={status.security.lockouts24h ? "attention" : undefined} href="/dashboard/admin/audit-logs" />
            <Stat label="Active sessions" value={status.records.activeSessions} hint="Signed-in devices" />
          </StatGrid>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Integrations">
              <ul className="space-y-2">
                {status.integrations.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-ink">{item.name}</span>
                    <StatusBadge tone={item.state === "CONNECTED" ? "success" : item.state === "ERROR" ? "danger" : item.state === "CONFIGURED" ? "info" : "neutral"}>
                      {item.state === "NOT_CONFIGURED" ? "Not configured" : item.state.charAt(0) + item.state.slice(1).toLowerCase()}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Activity, last 24 hours" description="Most frequent audited actions.">
              {!status.activity24h.length ? (
                <p className="text-sm text-ink-muted">No activity recorded.</p>
              ) : (
                <ul className="space-y-1.5">
                  {status.activity24h.map((row) => (
                    <li key={row.action} className="flex justify-between gap-3 text-sm">
                      <span className="truncate text-ink">{humanizeAction(row.action)}</span>
                      <span className="font-semibold text-ink">{row.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Platform">
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-ink-muted">Patients</dt><dd className="text-ink">{status.records.patients}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Claims</dt><dd className="text-ink">{status.records.claims}</dd></div>
                {Object.entries(status.records.users).map(([state, count]) => (
                  <div key={state} className="flex justify-between"><dt className="text-ink-muted">Users · {state.toLowerCase().replace("_", " ")}</dt><dd className="text-ink">{count}</dd></div>
                ))}
                <div className="flex justify-between"><dt className="text-ink-muted">Unread notifications</dt><dd className="text-ink">{status.records.unreadNotifications}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Server memory</dt><dd className="text-ink">{status.api.memoryMb} MB</dd></div>
                <div className="flex justify-between"><dt className="text-ink-muted">Node.js</dt><dd className="text-ink">{status.api.nodeVersion}</dd></div>
              </dl>
            </Card>
          </div>

          <ul className="space-y-1 text-xs text-ink-muted">
            {status.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      )}
    </AdminSectionPage>
  );
}
