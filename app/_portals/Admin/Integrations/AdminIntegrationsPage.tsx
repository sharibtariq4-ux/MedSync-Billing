// Admin portal › Integrations · route /dashboard/admin/integrations
// Page: Outside services MedSync depends on, as the server actually sees them.
"use client";

import { useEffect, useState } from "react";
import PhoneField from "@/app/components/ui/PhoneField";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import { listIntegrations, sendTestEmail, sendTestSms, type IntegrationState, type IntegrationStatus } from "@/app/lib/api-client";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";
import AccountKeys from "@/app/_portals/Admin/Integrations/AccountKeys";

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
      description="The services MedSync connects to. You can add this practice's own Stripe and Twilio keys; saved keys are encrypted and never shown."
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
              {item.keys && (item.key === "payments" || item.key === "sms") && (
                <AccountKeys provider={item.key === "payments" ? "stripe" : "twilio"} keys={item.keys} onChanged={async () => setItems(await listIntegrations())} />
              )}
              {item.key === "sms" && item.state === "CONFIGURED" && <TestSms />}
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

function TestSms() {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      const sent = await sendTestSms(phone);
      setResult({ tone: "success", text: `Test text sent to ${sent.sentTo}.` });
    } catch (sendError) {
      setResult({ tone: "error", text: sendError instanceof Error ? sendError.message : "The test text failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end gap-2">
        <PhoneField label="Mobile number for the test text" value={phone} onChange={setPhone} className="min-w-64 flex-1" />
        <Button size="sm" variant="secondary" loading={busy} disabled={!phone.trim()} onClick={() => void send()}>Send test text</Button>
      </div>
      {result && <div className="mt-3"><Alert tone={result.tone}>{result.text}</Alert></div>}
    </div>
  );
}
