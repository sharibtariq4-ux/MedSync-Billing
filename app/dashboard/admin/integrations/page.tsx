"use client";

import { useEffect, useState } from "react";
import Alert from "../../../components/ui/Alert";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Spinner from "../../../components/ui/Spinner";
import StatusBadge, { type StatusTone } from "../../../components/ui/StatusBadge";
import { listIntegrations, sendTestEmail, type IntegrationState, type IntegrationStatus } from "../../../lib/api-client";
import AdminSectionPage from "../AdminSectionPage";

const STATE: Record<IntegrationState, { label: string; tone: StatusTone }> = {
  CONNECTED: { label: "Connected", tone: "success" },
  CONFIGURED: { label: "Configured", tone: "info" },
  NOT_CONFIGURED: { label: "Not configured", tone: "neutral" },
  ERROR: { label: "Error", tone: "danger" },
};

/** Outside services MedSync depends on, as the server actually sees them. */
export default function IntegrationsPage() {
  const [items, setItems] = useState<IntegrationStatus[] | null>(null);
  const [error, setError] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    listIntegrations()
      .then((result) => !cancelled && setItems(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Integrations could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function testEmail() {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await sendTestEmail();
      setTestResult({ tone: "success", text: `Test email sent to ${result.sentTo}. Check that inbox.` });
    } catch (sendError) {
      setTestResult({ tone: "error", text: sendError instanceof Error ? sendError.message : "The test email failed." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <AdminSectionPage
      title="Integrations"
      description="The services MedSync connects to. Credentials are server-side secrets and are never entered or shown in the browser."
    >
      {error && <Alert tone="error">{error}</Alert>}
      {!items ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading integrations" /></div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {items.map((item) => (
            <Card
              key={item.key}
              title={item.name}
              description={item.purpose}
              actions={
                <div className="flex items-center gap-2">
                  {item.environment && <StatusBadge tone="neutral">{item.environment === "PRODUCTION" ? "Production" : "Test"}</StatusBadge>}
                  <StatusBadge tone={STATE[item.state].tone}>{STATE[item.state].label}</StatusBadge>
                </div>
              }
            >
              <p className="text-sm text-ink">{item.detail}</p>
              {item.state !== "CONNECTED" && (
                <div className="mt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">What it takes</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-muted">
                    {item.requirements.map((requirement) => <li key={requirement}>{requirement}</li>)}
                  </ul>
                </div>
              )}
              {item.key === "email" && item.state === "CONFIGURED" && (
                <div className="mt-4">
                  <Button size="sm" variant="secondary" loading={testing} onClick={() => void testEmail()}>Send test email to me</Button>
                  {testResult && <div className="mt-3"><Alert tone={testResult.tone}>{testResult.text}</Alert></div>}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </AdminSectionPage>
  );
}
