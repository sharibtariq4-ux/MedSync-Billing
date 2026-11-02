import BillingSummaryPanel from "../components/dashboards/BillingSummaryPanel";
import WorkspacePage from "../components/WorkspacePage";

const metrics = [
  {
    title: "Claims Submitted",
    description: "Claims submitted to payers",
  },
  {
    title: "Pending Payments",
    description: "Payments awaiting reconciliation",
  },
  {
    title: "Denials to Review",
    description: "Claims requiring follow-up",
  },
  {
    title: "Verification Requests",
    description: "Requests awaiting confirmation",
  },
];

const modules = [
  {
    number: "01",
    title: "Claims Management",
    description:
      "Prepare claims, review claim information, and monitor submission status.",
    tag: "Claims",
  },
  {
    number: "02",
    title: "AI Claim Verification",
    description:
      "Identify missing information, flag inconsistencies, and request confirmation from doctors, patients, or insurers.",
    tag: "AI Feature",
  },
  {
    number: "03",
    title: "Payments & Reconciliation",
    description:
      "Review payment records and match received payments to the appropriate claims.",
    tag: "Payments",
  },
  {
    number: "04",
    title: "Denial Management",
    description:
      "Review denied claims, document reasons, and organize follow-up actions.",
    tag: "Denials",
  },
  {
    number: "05",
    title: "Accounts Receivable",
    description:
      "Monitor outstanding balances and identify accounts requiring attention.",
    tag: "Receivables",
  },
  {
    number: "06",
    title: "Billing Reports",
    description:
      "Review billing activity, claim outcomes, and financial performance using actual records.",
    tag: "Reports",
  },
];

const verificationSteps = [
  {
    number: "01",
    title: "Receive claim",
    description: "Collect the claim and supporting information.",
  },
  {
    number: "02",
    title: "Check with AI",
    description: "Flag missing details and possible inconsistencies.",
  },
  {
    number: "03",
    title: "Request verification",
    description: "Contact the appropriate party when confirmation is needed.",
  },
  {
    number: "04",
    title: "Review and proceed",
    description: "Resolve outstanding issues before the next workflow step.",
  },
];

export default function BillingDashboardPage() {
  return (
    <WorkspacePage
      title="Billing Overview"
      description="Medical billing, claims management, and revenue-cycle operations."
    >
      <BillingSummaryPanel />
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-blue-700">
              MEDSYNC BILLING WORKSPACE
            </p>

            <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Manage the complete billing workflow
            </h2>

            <p className="mt-3 text-sm leading-6 text-slate-600">
              Prepare claims, verify information, track payments, review
              denials, and monitor outstanding balances from one workspace.
            </p>
          </div>

          <div className="flex size-20 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
            <svg
              viewBox="0 0 48 48"
              fill="none"
              className="size-11"
              aria-hidden="true"
            >
              <rect
                x="8"
                y="5"
                width="32"
                height="38"
                rx="7"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M16 16H32M16 23H32M16 30H24"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="m27 33 3 3 6-7"
                stroke="#16A34A"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <div className="border-t border-slate-100 bg-slate-50 px-6 py-3 sm:px-8">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-800">
              Workspace status:
            </span>{" "}
            No live billing records are connected yet.
          </p>
        </div>
      </div>

      <section className="mt-8">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Billing at a glance
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            These figures will populate when real billing records are
            connected.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map((metric) => (
            <div
              key={metric.title}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >
              <p className="text-sm font-medium text-slate-600">
                {metric.title}
              </p>

              <p className="mt-4 text-3xl font-bold tracking-tight text-slate-300">
                —
              </p>

              <p className="mt-2 text-xs leading-5 text-slate-500">
                {metric.description}
              </p>

              <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-400">
                Awaiting real records
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Billing modules
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Core workspaces planned for the billing team.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {modules.map((module) => (
            <article
              key={module.number}
              className="group rounded-xl border border-slate-200 bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-sm font-bold text-blue-700">
                  {module.number}
                </span>

                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  {module.tag}
                </span>
              </div>

              <h3 className="mt-5 font-semibold text-slate-900">
                {module.title}
              </h3>

              <p className="mt-2 text-sm leading-6 text-slate-600">
                {module.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            AI-powered claim verification
          </h2>

          <p className="mt-1 text-sm leading-6 text-slate-500">
            Planned workflow for detecting claim issues and obtaining
            confirmation before proceeding.
          </p>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {verificationSteps.map((step, index) => (
            <div key={step.number} className="relative">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <span className="text-xs font-bold tracking-wider text-blue-700">
                  STEP {step.number}
                </span>

                <h3 className="mt-3 font-semibold text-slate-900">
                  {step.title}
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {step.description}
                </p>
              </div>

              {index < verificationSteps.length - 1 && (
                <div className="hidden xl:block">
                  <svg
                    className="absolute -right-4 top-1/2 z-10 size-4 -translate-y-1/2 text-slate-400"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path
                      d="M5 12h14m-6-6 6 6-6 6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          ))}
        </div>

        <p className="mt-5 rounded-lg bg-blue-50 p-4 text-sm leading-6 text-blue-900">
          AI findings will support review, not automatically certify that a
          claim is legitimate. Required confirmation and authorized review
          will remain part of the workflow.
        </p>
      </section>

      <section className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-white text-slate-500">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="size-6"
            aria-hidden="true"
          >
            <path
              d="M4 5h16v14H4zM8 9h8M8 13h5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h2 className="mt-4 font-semibold text-slate-900">
          No billing activity yet
        </h2>

        <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">
          Once billing records and claims are available, this area can display
          recent submissions, verification requests, payments, and outstanding
          items.
        </p>
      </section>
    </WorkspacePage>
  );
}