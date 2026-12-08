// Admin portal › Automations · route /dashboard/admin/automations
// Page: Built-in automations: on/off, run now, and what each run did.
"use client";

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import Toggle from "@/app/components/ui/Toggle";
import {
  listAutomationRuns,
  listAutomations,
  runAutomation,
  setAutomationEnabled,
  type Automation,
  type AutomationRun,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTimeIn } from "@/app/lib/zoned-time";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

const RUN_STATUS: Record<AutomationRun["status"], { label: string; tone: StatusTone }> = {
  RUNNING: { label: "Running", tone: "pending" },
  SUCCESS: { label: "Succeeded", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
};

/** Built-in automations: on/off, run now, and what each run did. */
export default function AutomationsPage() {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const [automations, setAutomations] = useState<Automation[] | null>(null);
  const [runs, setRuns] = useState<AutomationRun[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const refresh = () =>
    Promise.all([listAutomations(), listAutomationRuns()])
      .then(([list, history]) => {
        setAutomations(list);
        setRuns(history);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Automations could not be loaded."));

  useEffect(() => {
    void refresh();
  }, []);

  const toggle = async (automation: Automation, enabled: boolean) => {
    setBusy(automation.key);
    setMessage(null);
    try {
      await setAutomationEnabled(automation.key, enabled);
      await refresh();
      setMessage({ tone: "success", text: `${automation.name} turned ${enabled ? "on" : "off"}.` });
    } catch (toggleError) {
      setMessage({ tone: "error", text: toggleError instanceof Error ? toggleError.message : "The change could not be saved." });
    } finally {
      setBusy(null);
    }
  };

  const run = async (automation: Automation) => {
    setBusy(automation.key);
    setMessage(null);
    try {
      const result = await runAutomation(automation.key);
      await refresh();
      setMessage(
        result.status === "SUCCESS"
          ? { tone: "success", text: `${automation.name}: ${result.summary ?? "done"}` }
          : { tone: "error", text: `${automation.name} failed: ${result.error ?? "unknown error"}` },
      );
    } catch (runError) {
      setMessage({ tone: "error", text: runError instanceof Error ? runError.message : "The automation could not be run." });
    } finally {
      setBusy(null);
    }
  };

  const nameOf = (key: string) => automations?.find((automation) => automation.key === key)?.name ?? key;

  return (
    <AdminSectionPage
      title="Automations"
      description="Routine work MedSync does on a schedule. Each one only re-checks records, notifies people in MedSync or assigns work; nothing is sent to payers or patients outside MedSync."
    >
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {message && <div className="mb-6"><Alert tone={message.tone}>{message.text}</Alert></div>}

      {!automations ? (
        error ? null : <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading automations" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {automations.map((automation) => (
              <Card key={automation.key} title={automation.name} description={automation.schedule}>
                <p className="text-sm text-ink">{automation.description}</p>
                <p className="mt-2 text-sm text-ink-muted"><span className="font-medium text-ink">What it does: </span>{automation.effect}</p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <Toggle
                    label={automation.enabled ? "On" : "Off"}
                    description={automation.enabled === automation.defaultEnabled ? "Default setting" : `Default: ${automation.defaultEnabled ? "on" : "off"}`}
                    checked={automation.enabled}
                    disabled={busy !== null}
                    onChange={(checked) => void toggle(automation, checked)}
                  />
                  <Button size="sm" variant="secondary" icon={<Play className="size-4" />} loading={busy === automation.key} loadingLabel="Running…" disabled={busy !== null} onClick={() => void run(automation)}>
                    Run now
                  </Button>
                </div>
                <p className="mt-3 text-xs text-ink-muted">
                  {automation.lastRun ? (
                    <>
                      Last run {formatDateTimeIn(automation.lastRun.startedAt, timeZone)} ({automation.lastRun.trigger === "MANUAL" ? "by hand" : "scheduled"}):{" "}
                      {automation.lastRun.status === "FAILED" ? `failed: ${automation.lastRun.error}` : automation.lastRun.summary ?? RUN_STATUS[automation.lastRun.status].label}
                    </>
                  ) : (
                    "Hasn't run yet."
                  )}
                </p>
              </Card>
            ))}
          </div>

          <Card title="Recent runs" description="The last 50 runs of every automation.">
            {!runs?.length ? (
              <p className="text-sm text-ink-muted">No runs yet. Scheduled runs start at their next scheduled time; use Run now to try one.</p>
            ) : (
              <div className="-mx-5 overflow-x-auto sm:-mx-6">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                    <tr>
                      <th scope="col" className="px-5 py-2 font-semibold sm:px-6">When</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Automation</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Started</th>
                      <th scope="col" className="px-3 py-2 font-semibold">Result</th>
                      <th scope="col" className="px-5 py-2 font-semibold sm:px-6">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {runs.map((entry) => (
                      <tr key={entry.id}>
                        <td className="whitespace-nowrap px-5 py-2.5 text-ink-muted sm:px-6">{formatDateTimeIn(entry.startedAt, timeZone)}</td>
                        <td className="px-3 py-2.5 text-ink">{nameOf(entry.key)}</td>
                        <td className="px-3 py-2.5 text-ink-muted">{entry.trigger === "MANUAL" ? "By hand" : "Scheduled"}</td>
                        <td className="px-3 py-2.5"><StatusBadge tone={RUN_STATUS[entry.status].tone}>{RUN_STATUS[entry.status].label}</StatusBadge></td>
                        <td className="px-5 py-2.5 text-ink sm:px-6">{entry.status === "FAILED" ? entry.error : entry.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </AdminSectionPage>
  );
}
