// Patient portal › Forms · route /dashboard/patient/forms
// Page: The patient's forms: what the practice asked them to fill in, and what they've completed.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { formatDate } from "@/app/lib/labels";
import { listMyForms, type FormSubmission } from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** The patient's forms: what the practice asked them to fill in, and what they've completed. */
export default function MyFormsPage() {
  const [forms, setForms] = useState<FormSubmission[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listMyForms()
      .then((result) => !cancelled && setForms(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your forms could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const waiting = forms?.filter((form) => form.status === "SENT") ?? [];
  const done = forms?.filter((form) => form.status === "COMPLETED") ?? [];

  return (
    <>
      <PageHeader eyebrow="My care" title="Forms" description="Complete these before your visit. It takes a few minutes and saves time at check-in." />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!forms ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="space-y-6">
          <Card title={`To complete (${waiting.length})`}>
            {!waiting.length ? (
              <p className="text-sm text-ink-muted">You&apos;re all caught up.</p>
            ) : (
              <ul className="divide-y divide-line">
                {waiting.map((form) => (
                  <li key={form.id}>
                    <Link href={`/dashboard/patient/forms/${form.id}`} className="flex items-center justify-between gap-3 py-3 text-sm hover:text-brand-blue">
                      <span className="flex items-center gap-3">
                        <ClipboardCheck className="size-5 text-teal" aria-hidden="true" />
                        <span>
                          <span className="block font-semibold text-ink">{form.templateSnapshot.name}</span>
                          <span className="text-xs text-ink-muted">Sent {formatDate(form.sentAt)}{form.dueAt ? ` · please complete by ${formatDate(form.dueAt)}` : ""}</span>
                        </span>
                      </span>
                      <span className="font-semibold text-brand-blue">Start →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {done.length > 0 && (
            <Card title="Completed">
              <ul className="divide-y divide-line">
                {done.map((form) => (
                  <li key={form.id}>
                    <Link href={`/dashboard/patient/forms/${form.id}`} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="font-semibold text-ink hover:text-brand-blue">{form.templateSnapshot.name}</span>
                      <StatusBadge tone="success">Completed {formatDate(form.completedAt)}</StatusBadge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
