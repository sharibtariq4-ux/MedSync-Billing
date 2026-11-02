"use client";

import { useMemo, useState } from "react";
import AdminSectionPage from "../AdminSectionPage";

type Period = "7" | "30" | "90";

type ReportCategory =
  | "Administration"
  | "Operations"
  | "Billing"
  | "AI Verification";

type Report = {
  id: string;
  title: string;
  category: ReportCategory;
  records: number;
  completed: number;
  pending: number;
  amount: number;
};

const REPORTS_BY_PERIOD: Record<Period, Report[]> = {
  "7": [
    { id: "users", title: "User Activity", category: "Administration", records: 128, completed: 124, pending: 4, amount: 0 },
    { id: "appointments", title: "Appointment Summary", category: "Operations", records: 86, completed: 72, pending: 14, amount: 0 },
    { id: "billing", title: "Billing & Payments", category: "Billing", records: 64, completed: 51, pending: 13, amount: 24750 },
    { id: "claims", title: "Claims Summary", category: "Billing", records: 42, completed: 30, pending: 12, amount: 31600 },
    { id: "verification", title: "AI Claim Verification", category: "AI Verification", records: 18, completed: 11, pending: 7, amount: 0 },
  ],
  "30": [
    { id: "users", title: "User Activity", category: "Administration", records: 462, completed: 450, pending: 12, amount: 0 },
    { id: "appointments", title: "Appointment Summary", category: "Operations", records: 324, completed: 282, pending: 42, amount: 0 },
    { id: "billing", title: "Billing & Payments", category: "Billing", records: 248, completed: 201, pending: 47, amount: 98400 },
    { id: "claims", title: "Claims Summary", category: "Billing", records: 176, completed: 131, pending: 45, amount: 145900 },
    { id: "verification", title: "AI Claim Verification", category: "AI Verification", records: 83, completed: 54, pending: 29, amount: 0 },
  ],
  "90": [
    { id: "users", title: "User Activity", category: "Administration", records: 1396, completed: 1350, pending: 46, amount: 0 },
    { id: "appointments", title: "Appointment Summary", category: "Operations", records: 982, completed: 861, pending: 121, amount: 0 },
    { id: "billing", title: "Billing & Payments", category: "Billing", records: 748, completed: 609, pending: 139, amount: 287650 },
    { id: "claims", title: "Claims Summary", category: "Billing", records: 532, completed: 401, pending: 131, amount: 423800 },
    { id: "verification", title: "AI Claim Verification", category: "AI Verification", records: 249, completed: 167, pending: 82, amount: 0 },
  ],
};

const CATEGORIES: Array<"All" | ReportCategory> = [
  "All",
  "Administration",
  "Operations",
  "Billing",
  "AI Verification",
];

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function escapeCsv(value: string | number) {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function AdminReportsPage() {
  const [period, setPeriod] = useState<Period>("30");
  const [category, setCategory] = useState<"All" | ReportCategory>("All");
  const [notice, setNotice] = useState("");

  const reports = REPORTS_BY_PERIOD[period];

  const filteredReports = useMemo(
    () =>
      reports.filter(
        (report) => category === "All" || report.category === category
      ),
    [reports, category]
  );

  const totalRecords = filteredReports.reduce(
    (sum, report) => sum + report.records,
    0
  );

  const totalCompleted = filteredReports.reduce(
    (sum, report) => sum + report.completed,
    0
  );

  const totalPending = filteredReports.reduce(
    (sum, report) => sum + report.pending,
    0
  );

  const totalBilling = filteredReports.reduce(
    (sum, report) => sum + report.amount,
    0
  );

  function exportCsv() {
    if (filteredReports.length === 0) {
      setNotice("No report data is available to export.");
      return;
    }

    const headers = [
      "Report",
      "Category",
      "Period (days)",
      "Records",
      "Completed",
      "Pending",
      "Amount (USD)",
      "Data Type",
    ];

    const rows = filteredReports.map((report) => [
      report.title,
      report.category,
      period,
      report.records,
      report.completed,
      report.pending,
      report.amount,
      "Illustrative demo data",
    ]);

    const csv = [
      headers.map(escapeCsv).join(","),
      ...rows.map((row) => row.map(escapeCsv).join(",")),
    ].join("\r\n");

    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `medsync-admin-reports-${period}-days.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setNotice(`${filteredReports.length} demo reports exported successfully.`);
  }

  return (
    <AdminSectionPage
      title="Reports"
      description="Review operational, billing, and claim-verification report summaries."
    >
      <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="text-sm font-semibold text-amber-900">
          Demonstration data
        </p>
        <p className="mt-1 text-sm leading-6 text-amber-800">
          These figures are illustrative examples, not actual MedSync Billing
          records. Reports will use real application data after backend
          integration.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Reporting period
            <select
              className={inputClass}
              value={period}
              onChange={(event) => {
                setPeriod(event.target.value as Period);
                setNotice("");
              }}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
          </label>

          <label className="text-sm font-medium text-slate-700">
            Report category
            <select
              className={inputClass}
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as "All" | ReportCategory);
                setNotice("");
              }}
            >
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item === "All" ? "All categories" : item}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total records</p>
          <p className="mt-2 text-3xl font-bold">
            {formatNumber(totalRecords)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across selected reports
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Completed items</p>
          <p className="mt-2 text-3xl font-bold text-green-700">
            {formatNumber(totalCompleted)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Example completed counts
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Pending items</p>
          <p className="mt-2 text-3xl font-bold text-amber-600">
            {formatNumber(totalPending)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Example outstanding counts
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Billing amount</p>
          <p className="mt-2 text-3xl font-bold text-blue-700">
            {formatCurrency(totalBilling)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Illustrative USD amount
          </p>
        </div>
      </div>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Available reports</h2>
            <p className="mt-1 text-sm text-slate-500">
              Select a reporting period or category to update this table.
            </p>
          </div>

          <button
            type="button"
            onClick={exportCsv}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Export CSV
          </button>
        </div>

        {notice && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
          >
            {notice}
          </p>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Report</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Records</th>
                <th className="px-4 py-3 font-medium">Completed</th>
                <th className="px-4 py-3 font-medium">Pending</th>
                <th className="px-4 py-3 font-medium">Amount</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredReports.map((report) => (
                <tr key={report.id} className="hover:bg-slate-50">
                  <td className="px-4 py-4 font-medium text-slate-900">
                    {report.title}
                  </td>
                  <td className="px-4 py-4 text-slate-600">
                    {report.category}
                  </td>
                  <td className="px-4 py-4">
                    {formatNumber(report.records)}
                  </td>
                  <td className="px-4 py-4 text-green-700">
                    {formatNumber(report.completed)}
                  </td>
                  <td className="px-4 py-4 text-amber-700">
                    {formatNumber(report.pending)}
                  </td>
                  <td className="px-4 py-4 font-medium">
                    {report.amount === 0
                      ? "—"
                      : formatCurrency(report.amount)}
                  </td>
                </tr>
              ))}

              {filteredReports.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    No reports match this category.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Showing {filteredReports.length} of {reports.length} report categories
          for the selected period.
        </p>
      </section>
    </AdminSectionPage>
  );
}