
"use client";

import dynamic from "next/dynamic";

const PatientsClient = dynamic(
  () => import("./patients-client"),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-sm text-gray-500">
        Loading patients...
      </div>
    ),
  }
);

export default function Page() {
  return <PatientsClient />;
}
