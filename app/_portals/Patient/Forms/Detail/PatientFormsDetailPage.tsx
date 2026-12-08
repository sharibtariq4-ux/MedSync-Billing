// Patient portal › Forms › Detail · route /dashboard/patient/forms/[id]
// Page: One form the practice sent to the patient: fill it in and send it, or see the answers already sent.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { FormAnswersView, FormRenderer } from "@/app/components/forms/FormRenderer";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import { getMyForm, submitMyForm, type FormSubmission } from "@/app/lib/records-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

export default function MyFormPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading form" /></div>}>
      <MyForm />
    </Suspense>
  );
}

function MyForm() {
  const { id } = useParams<{ id: string }>();
  const [form, setForm] = useState<FormSubmission | null>(null);
  const [error, setError] = useState("");
  const [justSent, setJustSent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getMyForm(id)
      .then((result) => !cancelled && setForm(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The form could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!form) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading form" /></div>;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/dashboard/patient/forms" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Forms</Link>
      <PageHeader eyebrow="Form" title={form.templateSnapshot.name} description={form.templateSnapshot.description ?? undefined} />
      {justSent && <div className="mb-6"><Alert tone="success" title="Thank you">Your answers were sent to the practice.</Alert></div>}
      <Card>
        {form.status === "SENT" ? (
          <FormRenderer
            fields={form.templateSnapshot.fields}
            submitLabel="Submit to the practice"
            onSubmit={async (answers, signatureName) => {
              setForm(await submitMyForm(form.id, answers, signatureName));
              setJustSent(true);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        ) : (
          <FormAnswersView fields={form.templateSnapshot.fields} answers={form.answers} signatureName={form.signatureName} signedAt={form.signedAt} />
        )}
      </Card>
    </div>
  );
}
