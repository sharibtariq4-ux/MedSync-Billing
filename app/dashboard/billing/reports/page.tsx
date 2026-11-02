import BillingSectionPage from "../BillingSectionPage";

export default function BillingReportsPage() {
  return (
    <BillingSectionPage
      title="Billing Reports"
      description="Review claim activity, payment performance, denials, and outstanding balances."
      emptyTitle="No billing report data available"
      emptyDescription="Reports will populate when the application has actual billing, claim, payment, and denial records."
      capabilities={[
        "Review claims submitted and their current statuses",
        "Summarize collected payments and outstanding balances",
        "Analyze denial reasons and resolution rates",
        "Monitor claim verification outcomes",
        "Filter reports by period, payer, or status",
        "Export report results after real data is connected",
      ]}
    />
  );
}