"use client";

import Link from "next/link";
import { ArrowRight, LockKeyhole, MessageSquareText, ShieldCheck } from "lucide-react";
import Companion from "../../components/companions/Companion";
import MedBotOrb from "../../components/MedBotOrb";
import { useAuth } from "../../lib/auth/AuthProvider";
import { workspaceForRole, workspaceHome, type WorkspaceRole } from "../../lib/roles";
import { PageHeader } from "../components/WorkspacePage";

/** What MedBot will help each workspace with once it is built. */
const PLANNED_HELP: Record<WorkspaceRole, string[]> = {
  admin: [
    "Summarize user activity and access changes",
    "Explain organization and permission settings",
    "Highlight operational trends in your reports",
  ],
  billing: [
    "Review claims for missing or inconsistent information",
    "Suggest coding checks before submission",
    "Explain denial reasons and possible next steps",
  ],
  doctor: [
    "Summarize your day's schedule",
    "Find details in records you're authorized to see",
    "Help prepare documentation for review",
  ],
  receptionist: [
    "Find open appointment times",
    "Answer front-desk questions about scheduling rules",
    "Prepare reminders and check-in lists",
  ],
  patient: [
    "Explain your appointments and how to book or cancel",
    "Answer questions about using the portal",
    "Point you to the right contact at your clinic",
  ],
};

export default function AiChatPage() {
  const { user } = useAuth();
  const workspace = workspaceForRole(user.role);

  return (
    <>
      <PageHeader
        eyebrow="Intelligence"
        title="AI Chat"
        description="MedBot, the MedSync assistant, is being built. This page shows what it will do in your workspace."
      />

      <section className="medsync-enter medsync-atmosphere overflow-hidden rounded-[28px] bg-navy p-7 text-white sm:p-10">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-center">
          <span className="flex items-end gap-2">
            <MedBotOrb size={96} label="MedBot" />
            <Companion size={96} />
          </span>
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-xs font-semibold text-amber-200">
              Coming soon · not active yet
            </span>
            <h2 className="mt-4 text-2xl font-bold">MedBot isn&apos;t available yet</h2>
            <p className="mt-3 leading-7 text-slate-300">
              When it launches, MedBot will answer questions and help with routine work, using only the information
              your role is already allowed to see. Until then, nothing you do in MedSync is sent to an AI service.
            </p>
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="medsync-enter medsync-enter-delay-1 rounded-2xl border border-line bg-surface p-6 shadow-(--medsync-shadow) sm:p-7">
          <h2 className="flex items-center gap-2 font-semibold text-ink">
            <MessageSquareText className="size-5 text-brand-blue" aria-hidden="true" />
            Planned for your workspace
          </h2>
          <ul className="mt-4 space-y-2.5">
            {PLANNED_HELP[workspace].map((item) => (
              <li key={item} className="rounded-xl border border-line bg-surface-muted px-4 py-3 text-sm text-ink">{item}</li>
            ))}
          </ul>
        </section>

        <section className="medsync-enter medsync-enter-delay-2 space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-(--medsync-shadow) sm:p-7">
          <h2 className="font-semibold text-ink">How it will protect your data</h2>
          <p className="flex items-start gap-3 text-sm leading-6 text-ink-muted">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-teal" aria-hidden="true" />
            Answers are limited to records and data your role can already open.
          </p>
          <p className="flex items-start gap-3 text-sm leading-6 text-ink-muted">
            <LockKeyhole className="mt-0.5 size-5 shrink-0 text-teal" aria-hidden="true" />
            Requests go through the MedSync server; AI provider keys never reach your browser.
          </p>
          <Link
            href={workspaceHome(user.role)}
            className="group mt-2 flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-sm font-medium text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"
          >
            Back to my overview
            <ArrowRight className="size-4 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-blue" aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  );
}
