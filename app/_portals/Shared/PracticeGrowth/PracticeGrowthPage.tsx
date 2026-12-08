// Shared by several portals › Practice Growth · route /dashboard/growth
// Page: Where patients come from, whether they come back, and what staff earned.
"use client";

import { useState } from "react";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import TextField from "@/app/components/ui/TextField";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { localDate } from "@/app/lib/business-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import CommissionsTab from "@/app/_portals/Shared/PracticeGrowth/CommissionsTab";
import ReferralTab from "@/app/_portals/Shared/PracticeGrowth/ReferralTab";
import RetentionTab from "@/app/_portals/Shared/PracticeGrowth/RetentionTab";

type Tab = "referrals" | "retention" | "commissions";

/** Where patients come from, whether they come back, and what staff earned. */
export default function GrowthPage() {
  const { can } = useAuth();
  const canPay = can("users.manage") && can("reports.financial");
  const [tab, setTab] = useState<Tab>("referrals");
  const [from, setFrom] = useState(() => {
    const today = new Date();
    return localDate(new Date(today.getFullYear(), today.getMonth() - 2, 1));
  });
  const [to, setTo] = useState(() => localDate());

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "referrals", label: "Referral sources" },
    { key: "retention", label: "Retention" },
    ...(canPay ? [{ key: "commissions" as const, label: "Commissions" }] : []),
  ];
  const validPeriod = Boolean(from && to && from <= to);

  return (
    <>
      <PageHeader
        eyebrow="Reports"
        title="Practice growth"
        description="See which referral sources bring in new patients, how many patients come back, and what each staff member earned in commission."
      />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <SegmentedTabs label="Report" value={tab} options={tabs} onChange={setTab} />
        <div className="grid w-full max-w-sm grid-cols-2 gap-3">
          <TextField label="From" type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
          <TextField label="To" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        </div>
      </div>
      {!validPeriod ? (
        <p className="text-sm text-ink-muted">Choose a start date on or before the end date.</p>
      ) : tab === "referrals" ? (
        <ReferralTab from={from} to={to} canEditSources={can("organization.manage")} />
      ) : tab === "retention" ? (
        <RetentionTab from={from} to={to} />
      ) : (
        <CommissionsTab from={from} to={to} />
      )}
    </>
  );
}
