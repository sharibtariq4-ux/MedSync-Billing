import type { ReactNode } from "react";
import WorkspacePage from "../components/WorkspacePage";

type BillingSectionPageProps = {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  capabilities: string[];
  children?: ReactNode;
};

export default function BillingSectionPage({
  title,
  description,
  emptyTitle,
  emptyDescription,
  capabilities,
  children,
}: BillingSectionPageProps) {
  return (
    <WorkspacePage
      title={title}
      description={description}
    >
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
          Billing workspace
        </p>

        <h2 className="mt-2 text-lg font-semibold text-slate-900">
          {title}
        </h2>

        <p className="mt-2 text-sm leading-6 text-slate-600">
          {description}
        </p>

        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="font-medium text-slate-800">{emptyTitle}</p>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {emptyDescription}
          </p>
        </div>
      </section>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="font-semibold text-slate-900">
          Planned capabilities
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Not available yet. These will be built on your organization&apos;s real records.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {capabilities.map((capability) => (
            <div
              key={capability}
              className="flex items-start gap-3 rounded-lg border border-slate-200 p-4"
            >
              <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-400" />

              <p className="text-sm leading-6 text-slate-700">
                {capability}
              </p>
            </div>
          ))}
        </div>
      </section>

      {children}
    </WorkspacePage>
  );
}