import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, LockKeyhole } from "lucide-react";
import MedBotOrb from "../components/MedBotOrb";
import MarketingShell from "../components/landing/MarketingShell";
import { CtaBand, FaqSection, GhostLink, PrimaryLink, STATUS_NOTES, StatusPill } from "../components/landing/blocks";
import { AI_GROUP, FEATURE_GROUPS, STATUS_LABELS, type FeatureGroup, type FeatureStatus } from "../components/landing/content";
import { GENERAL_FAQS } from "../components/landing/site";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Medical billing, coding, scheduling, patient and doctor management, admin controls and the MedBot AI assistant, in one platform.",
};

/** Anchor ids (linked from the header menu) and who uses each group. */
const SECTION_META: Record<string, { id: string; audience: string }> = {
  "Medical Billing": { id: "billing", audience: "Billing specialists" },
  "Medical Coding": { id: "coding", audience: "Doctors and billing specialists" },
  "Patient Management": { id: "patients", audience: "Reception, doctors and patients" },
  "Doctor Management": { id: "care", audience: "Doctors" },
  "Reception Management": { id: "scheduling", audience: "Receptionists" },
  "Admin Management": { id: "admin", audience: "Administrators" },
};

function FeatureRow({ group, index }: { group: FeatureGroup; index: number }) {
  const meta = SECTION_META[group.title];
  const Icon = group.icon;
  return (
    <section id={meta?.id} className={`scroll-mt-24 ${index % 2 ? "bg-surface" : ""} border-t border-line`}>
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:px-8 lg:py-20">
        <div className="medsync-reveal">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-linear-to-br from-brand-blue/12 to-teal/15 text-brand-blue">
            <Icon className="size-7" aria-hidden="true" />
          </span>
          <h2 className="mt-6 text-3xl font-bold tracking-tight text-ink">{group.title}</h2>
          <p className="mt-3 max-w-md leading-7 text-ink-muted">{group.summary}</p>
          {meta && (
            <p className="mt-5 inline-flex rounded-full border border-line bg-canvas px-3.5 py-1.5 text-xs font-semibold text-ink-muted">
              Used by: {meta.audience}
            </p>
          )}
        </div>
        <ul className="medsync-reveal grid gap-3 sm:grid-cols-2">
          {group.items.map((item) => (
            <li key={item.label} className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-canvas p-4 text-sm">
              <span className="font-medium text-ink">{item.label}</span>
              <StatusPill status={item.status} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function FeaturesPage() {
  return (
    <MarketingShell>
      <section className="medsync-atmosphere bg-navy-deep text-white">
        <div className="medsync-enter mx-auto max-w-4xl px-5 pb-16 pt-14 text-center sm:pt-20 lg:px-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal/25 bg-teal/10 px-4 py-2 text-sm text-teal-100">
            <span className="size-2 rounded-full bg-teal" />
            Platform features
          </span>
          <h1 className="mt-7 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Everything your practice runs on,{" "}
            <span className="bg-linear-to-r from-brand-blue via-cyan-300 to-teal bg-clip-text text-transparent">in one place.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-slate-300 sm:text-lg">
            From the first booking to the final payment: scheduling, clinical documentation, coding, billing, reporting and
            an AI assistant, all sharing the same secure record.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <PrimaryLink href="/demo">Book a demo</PrimaryLink>
            <GhostLink href="/pricing">See pricing</GhostLink>
          </div>
        </div>
        {/* Jump bar */}
        <nav aria-label="Feature sections" className="border-t border-white/10">
          <ul className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-5 py-4 lg:justify-center lg:px-8">
            {[...FEATURE_GROUPS.map((g) => ({ label: g.title, id: SECTION_META[g.title]?.id })), { label: "AI assistant", id: "ai" }].map(
              (item) =>
                item.id && (
                  <li key={item.id} className="shrink-0">
                    <a
                      href={`#${item.id}`}
                      className="block rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-teal/40 hover:text-white"
                    >
                      {item.label}
                    </a>
                  </li>
                ),
            )}
          </ul>
        </nav>
      </section>

      <div className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
        <dl className="mx-auto grid max-w-4xl gap-3 sm:grid-cols-3">
          {(Object.keys(STATUS_NOTES) as FeatureStatus[]).map((status) => (
            <div key={status} className="rounded-2xl border border-line bg-surface px-4 py-3">
              <dt><StatusPill status={status} /></dt>
              <dd className="mt-1 text-xs leading-5 text-ink-muted">{STATUS_NOTES[status]}</dd>
            </div>
          ))}
        </dl>
      </div>

      {FEATURE_GROUPS.map((group, index) => (
        <FeatureRow key={group.title} group={group} index={index} />
      ))}

      {/* AI */}
      <section id="ai" className="scroll-mt-24 border-t border-line px-5 py-16 lg:px-8 lg:py-20">
        <article className="medsync-reveal medsync-atmosphere mx-auto grid max-w-7xl gap-8 overflow-hidden rounded-[28px] bg-navy p-7 text-white sm:p-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <MedBotOrb size={64} />
            <h2 className="mt-6 text-3xl font-bold">{AI_GROUP.title}</h2>
            <p className="mt-3 max-w-md leading-7 text-slate-300">{AI_GROUP.summary}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {AI_GROUP.items.map((item) => (
              <li key={item.label} className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
                <span>{item.label}</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-400" />
                  {STATUS_LABELS[item.status]}
                </span>
              </li>
            ))}
          </ul>
        </article>
      </section>

      {/* Security */}
      <section className="mx-auto max-w-7xl px-5 lg:px-8">
        <div className="medsync-reveal flex flex-col items-start gap-5 rounded-[28px] border border-line bg-surface p-7 sm:flex-row sm:items-center sm:justify-between sm:p-9">
          <div className="flex gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-teal/15 text-teal">
              <LockKeyhole className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xl font-bold text-ink">Security in every feature</h2>
              <p className="mt-1 max-w-xl text-sm leading-6 text-ink-muted">
                Role-based access, organization-scoped data, session protection and a full audit trail.
              </p>
            </div>
          </div>
          <Link href="/security" className="group inline-flex shrink-0 items-center gap-1.5 font-semibold text-brand-blue">
            How we protect your data <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <FaqSection faqs={GENERAL_FAQS} />
      <CtaBand />
    </MarketingShell>
  );
}
