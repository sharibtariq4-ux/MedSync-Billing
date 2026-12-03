"use client";

import { Localized, useT } from "../../lib/language";
import { useAuth } from "../../lib/auth/AuthProvider";
import ApprovalsList from "../components/ApprovalsList";
import { PageHeader } from "../components/WorkspacePage";

/** Patients who signed up without a QR code wait here for the front desk or an administrator. */
export default function PatientRequestsPage() {
  const t = useT();
  const { user } = useAuth();
  return (
    <Localized>
      <PageHeader
        eyebrow={user.organization.name}
        title={t("Patient Sign-ups")}
        description={t("Patients who signed up without their QR code. Check who they are, then approve, reject or ask for changes.")}
      />
      <ApprovalsList reach="patients" />
    </Localized>
  );
}
