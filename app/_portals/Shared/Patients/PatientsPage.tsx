
"use client";

import dynamic from "next/dynamic";

const PatientsClient = dynamic(
  () => import("@/app/_portals/Shared/Patients/patients-client"),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-sm text-ink-muted">
        Loading patients...
      </div>
    ),
  }
);

export default function Page() {
  return <PatientsClient />;
}
