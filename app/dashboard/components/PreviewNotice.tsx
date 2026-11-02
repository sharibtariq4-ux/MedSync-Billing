export type PreviewKind = "local" | "sample";

/**
 * Pages not yet connected to the API. Remove a route here when its module is
 * migrated to the database (Stage 6) so the notice can never outlive the gap.
 */
const PREVIEW_ROUTES: Array<{ prefix: string; kind: PreviewKind }> = [
  { prefix: "/dashboard/billing/claims", kind: "local" },
  { prefix: "/dashboard/billing/payments", kind: "local" },
  { prefix: "/dashboard/billing/denials", kind: "local" },
  { prefix: "/dashboard/billing/receivables", kind: "local" },
  { prefix: "/dashboard/admin/reports", kind: "sample" },
];

export function previewKindFor(pathname: string): PreviewKind | null {
  return PREVIEW_ROUTES.find((route) => pathname.startsWith(route.prefix))?.kind ?? null;
}

const COPY: Record<PreviewKind, { title: string; body: string }> = {
  local: {
    title: "Preview module · not saved to your organization",
    body: "Records on this page are kept only in this browser and are not shared, secured or backed up by MedSync. Do not enter real patient information here.",
  },
  sample: {
    title: "Sample figures · not your organization's data",
    body: "The numbers on this page are illustrative placeholders for layout review. Real reports will be calculated from your organization's records.",
  },
};

export default function PreviewNotice({ kind }: { kind: PreviewKind }) {
  const copy = COPY[kind];
  return (
    <div
      role="note"
      className="flex gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm leading-6 text-ink"
    >
      <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-amber-500" />
      <p>
        <span className="font-semibold">{copy.title}.</span>{" "}
        <span className="text-ink-muted">{copy.body}</span>
      </p>
    </div>
  );
}
