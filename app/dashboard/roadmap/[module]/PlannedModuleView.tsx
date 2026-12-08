"use client";

import Link from "next/link";
import { ArrowRight, CalendarClock, Check, Plug } from "lucide-react";
import { useAuth } from "../../../lib/auth/AuthProvider";
import { findPlannedModule } from "../../../lib/planned-modules";
import { workspaceForRole, workspaceHome } from "../../../lib/roles";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

/** What a not-yet-built module will do, and where to go today. */
export default function PlannedModuleView({ slug }: { slug: string }) {
  const { user } = useAuth();
  const plannedModule = findPlannedModule(slug);
  if (!plannedModule) return null;

  const workspace = workspaceForRole(user.role);
  const related = [
    ...plannedModule.related.filter((link) => link.roles.includes(workspace)),
    { label: "Back to my overview", href: workspaceHome(user.role) },
  ];

  return (
    <>
      <title>{`${plannedModule.title} | MedSync Billing`}</title>
      <PageHeader eyebrow="Planned module" title={plannedModule.title} description={plannedModule.summary} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="medsync-enter rounded-2xl border border-line bg-surface p-6 shadow-(--medsync-shadow) sm:p-7">
          <div className="flex items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600">
              <CalendarClock className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold text-ink">Not available yet</h2>
              <p className="mt-1 text-sm leading-6 text-ink-muted">
                This part of MedSync Billing is on the roadmap. Nothing here is live, and no data is collected on this
                page.
              </p>
            </div>
          </div>

          <h3 className="mt-7 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">What it will include</h3>
          <ul className="mt-3 space-y-2.5">
            {plannedModule.includes.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-ink">
                <Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>

          {plannedModule.dependsOn && (
            <div className="mt-7 flex items-start gap-3 rounded-xl border border-line bg-surface-muted p-4 text-sm leading-6 text-ink-muted">
              <Plug className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden="true" />
              <p><span className="font-semibold text-ink">Requires:</span> {plannedModule.dependsOn}</p>
            </div>
          )}
        </section>

        <section className="medsync-enter medsync-enter-delay-1 rounded-2xl border border-line bg-surface p-6 shadow-(--medsync-shadow) sm:p-7">
          <h2 className="font-semibold text-ink">What you can do today</h2>
          <ul className="mt-4 space-y-2">
            {related.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-sm font-medium text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"
                >
                  {link.label}
                  <ArrowRight className="size-4 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-blue" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
