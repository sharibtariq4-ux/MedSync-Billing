"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Alert from "../components/ui/Alert";
import Spinner from "../components/ui/Spinner";
import { ResubmitForm } from "../components/auth/SignUpForm";
import { getResubmitDetails, RESUBMIT_KEY, type ResubmitDetails } from "../lib/accounts-client";
import { useT } from "../lib/language";
import { portalForRole } from "../lib/portals";

/** The pass from the login answer is kept in this tab only (sessionStorage) and lasts 30 minutes. */
export default function ResubmitView() {
  const t = useT();
  const [state, setState] = useState<{ token: string; details: ResubmitDetails } | { error: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const token = sessionStorage.getItem(RESUBMIT_KEY);
    const load = token
      ? getResubmitDetails(token).then((details) => ({ token, details }))
      : Promise.reject(new Error("Log in again to change your details."));
    load
      .then((result) => !cancelled && setState(result))
      .catch((error: unknown) => !cancelled && setState({ error: error instanceof Error ? error.message : "Log in again to change your details." }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) return <div className="flex justify-center py-10 text-brand-blue"><Spinner label={t("Loading")} /></div>;
  if ("error" in state) {
    return (
      <div className="mt-6 space-y-4">
        <Alert tone="error">{t(state.error)}</Alert>
        <Link href="/portals" className="font-semibold text-brand-blue">{t("Go to log in")}</Link>
      </div>
    );
  }
  return <ResubmitForm portal={portalForRole(state.details.role).slug} token={state.token} details={state.details} />;
}
