// Website › shared component (components)
// What it does: The MedSync logo mark.
export default function MedSyncMark({ compact = false }: { compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center bg-linear-to-br from-teal to-brand-blue font-bold tracking-tight text-white shadow-md shadow-navy-deep/20 ring-1 ring-white/20 ${
        compact
          ? "size-9 rounded-lg text-xs"
          : "size-12 rounded-xl text-sm"
      }`}
    >
      MS
    </span>
  );
}
