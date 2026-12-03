"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

type Topic = {
  id: string;
  group: "FIRST_AID" | "MINOR_ILLNESS";
  title: string;
  category: string;
  severity: "EMERGENCY" | "URGENT" | "DEPENDS" | "SELF-CARE";
  keywords: string[];
  summary: string;
  callEmergencyIf: string[];
  seeDoctorIf: string[];
  whatToDo: string[];
  doNot: string[];
};

const SEVERITY: Record<Topic["severity"], { label: string; className: string }> = {
  EMERGENCY: { label: "Emergency", className: "border-red-500/30 bg-red-500/10" },
  URGENT: { label: "Urgent", className: "border-amber-500/35 bg-amber-500/10" },
  DEPENDS: { label: "Depends", className: "border-brand-blue/25 bg-brand-blue/8" },
  "SELF-CARE": { label: "Self-care", className: "border-emerald-500/30 bg-emerald-500/10" },
};

const GROUPS = [
  { value: "ALL", label: "All" },
  { value: "FIRST_AID", label: "First aid" },
  { value: "MINOR_ILLNESS", label: "Common illnesses" },
] as const;

function List({ title, items, tone }: { title: string; items: string[]; tone?: "danger" }) {
  if (!items.length) return null;
  return (
    <div className={tone === "danger" ? "rounded-lg border border-red-500/30 bg-red-500/10 p-3" : ""}>
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

export default function FirstAidGuide() {
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<(typeof GROUPS)[number]["value"]>("ALL");

  useEffect(() => {
    let active = true;
    fetch("/api/v1/first-aid")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: { topics: Topic[] }) => {
        if (active) setTopics(data.topics);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // A link such as /first-aid#fa-005 opens that topic once the guide has loaded.
  useEffect(() => {
    if (!topics || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [topics]);

  const shown = useMemo(() => {
    // Each word must start a word in the topic, so "burn" finds burns but not heartburn.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean).map((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    return (topics ?? []).filter((topic) => {
      if (group !== "ALL" && topic.group !== group) return false;
      const text = `${topic.title} ${topic.category} ${topic.keywords.join(" ")} ${topic.summary}`.toLowerCase();
      return words.every((word) => word.test(text));
    });
  }, [topics, query, group]);

  return (
    <section className="mx-auto max-w-5xl px-5 py-12 lg:px-8">
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-ink">
        <p className="font-semibold">In an emergency, call for help first.</p>
        <p className="mt-1">
          Pakistan: Rescue <strong>1122</strong> or Edhi ambulance <strong>115</strong>. US: <strong>911</strong>. UK: <strong>999</strong>. EU: <strong>112</strong>.
          If someone might hurt themselves, call now and stay with them.
        </p>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search the guide</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search, e.g. burn, fever, nosebleed"
            className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink"
          />
        </label>
        <div className="flex gap-2" role="group" aria-label="Show">
          {GROUPS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={group === option.value}
              onClick={() => setGroup(option.value)}
              className={`rounded-full border px-3 py-1.5 text-sm ${group === option.value ? "border-brand-blue bg-brand-blue text-white" : "border-line bg-surface text-ink hover:bg-surface-muted"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className="mt-8 text-sm text-ink-muted">The guide couldn&apos;t be loaded. Refresh the page to try again.</p>}
      {!topics && !failed && <p className="mt-8 text-sm text-ink-muted" role="status">Loading the guide…</p>}
      {topics && !shown.length && <p className="mt-8 text-sm text-ink-muted">Nothing matches that search.</p>}

      <ul className="mt-6 space-y-4">
        {shown.map((topic) => (
          <li key={topic.id} id={topic.id.toLowerCase()} className="scroll-mt-24 rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-ink">{topic.title}</h3>
              <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold text-ink ${SEVERITY[topic.severity].className}`}>{SEVERITY[topic.severity].label}</span>
              <span className="text-xs text-ink-muted" translate="no">{topic.id}</span>
            </div>
            <p className="mt-2 text-sm text-ink">{topic.summary}</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <h4 className="text-sm font-semibold text-ink">What to do</h4>
                <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-ink">
                  {topic.whatToDo.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </div>
              <div className="space-y-3">
                <List title="Call emergency services if" items={topic.callEmergencyIf} tone="danger" />
                <List title="See a doctor or pharmacist if" items={topic.seeDoctorIf} />
                <List title="Do not" items={topic.doNot.map((line) => line.replace(/^Do not /, ""))} />
              </div>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-8 text-xs text-ink-muted">
        General information only, not a diagnosis. For medicines from a pharmacy, follow the dose on the packet or ask a pharmacist.
        For a baby or child, someone pregnant, an older person or someone with a long-term condition, or if symptoms are getting worse, contact a doctor or pharmacist.
      </p>
    </section>
  );
}
