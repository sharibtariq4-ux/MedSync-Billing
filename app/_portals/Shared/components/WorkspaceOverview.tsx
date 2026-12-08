// Shared by several portals › shared parts
// Part of this tab: Role landing page: a personal welcome plus the modules this role can use.
"use client";

import Companion from "@/app/components/companions/Companion";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { navigationFor, type NavItem } from "@/app/lib/navigation";
import { ROLE_LABELS } from "@/app/lib/roles";
import { formatCalendarDate, zonedParts } from "@/app/lib/zoned-time";

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * Role landing page: a personal welcome plus the modules this role can use.
 * Live workspace metrics replace the module grid's top slot in Stage 5; until
 * then nothing here is invented.
 */
export default function WorkspaceOverview({
  intro,
  children,
}: {
  intro: string;
  children?: ReactNode;
}) {
  const { user } = useAuth();
  // The hospital's own day and hour, so the date matches "today's schedule" below it.
  const now = zonedParts(new Date(), user.organization.timezone);
  const firstName = user.firstName ?? user.email.split("@")[0];
  const items = navigationFor(user).filter((section) => section.title !== "Account").flatMap((section) =>
    section.items.map((item) => ({ ...item, section: section.title })),
  );
  const available = items.filter((item) => item.status !== "planned" && item.href && item.label !== "Overview");
  const planned = items.filter((item) => item.status === "planned");

  return (
    <div className="space-y-8">
      <section className="medsync-atmosphere relative overflow-hidden rounded-3xl px-6 py-8 text-white shadow-lg shadow-navy-deep/20 sm:px-10 sm:py-10">
        <p className="text-sm text-slate-300">
          {formatCalendarDate(now.date, { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          {greeting(Math.floor(now.minutes / 60))}, {firstName}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">{intro}</p>
        {/* The theme's companion patrols the empty right side of the banner on larger screens. */}
        <Companion size={110} patrol className="absolute bottom-2 right-6 hidden md:block" />
        <div className="mt-6 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 font-medium">
            {ROLE_LABELS[user.role]}
          </span>
          <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 font-medium">
            {user.organization.name}
          </span>
        </div>
      </section>

      {children}

      <section aria-labelledby="modules-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="modules-heading" className="text-lg font-semibold text-ink">Your workspace</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Modules available to your role. <strong className="font-semibold text-ink">Live</strong> modules use your
              organization&apos;s secure records; <strong className="font-semibold text-ink">Preview</strong> modules keep
              data in this browser only.
            </p>
          </div>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {available.map((item) => (
            <li key={item.label}>
              <ModuleCard item={item} section={item.section} />
            </li>
          ))}
        </ul>
      </section>

      {planned.length > 0 && (
        <section aria-labelledby="planned-heading" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="planned-heading" className="text-base font-semibold text-ink">Coming to your workspace</h2>
          <p className="mt-1 text-sm text-ink-muted">These modules are planned and not available yet.</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {planned.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.label}
                  className="inline-flex items-center gap-2 rounded-full border border-dashed border-line bg-surface-muted px-3 py-1.5 text-sm text-ink-muted"
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {item.label}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function ModuleCard({ item, section }: { item: NavItem; section: string }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href!}
      className="group flex h-full items-start gap-4 rounded-2xl border border-line bg-surface p-5 shadow-(--medsync-shadow) transition hover:-translate-y-0.5 hover:border-brand-blue/30"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-teal/15 to-brand-blue/15 text-brand-blue">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-semibold text-ink">{item.label}</span>
          <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-ink-muted opacity-0 transition group-hover:opacity-100" />
        </span>
        <span className="mt-0.5 block text-xs text-ink-muted">{section}</span>
        <span className="mt-3 block">
          {item.status === "ready" ? (
            <StatusBadge tone="success">Live</StatusBadge>
          ) : (
            <StatusBadge tone="warning">Preview</StatusBadge>
          )}
        </span>
      </span>
    </Link>
  );
}
