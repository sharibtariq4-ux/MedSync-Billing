// Website › shared component (public website)
// What it does: The MedSync logo with its name, used on the public website.
import MedSyncMark from "../MedSyncMark";

/** Logo and wordmark for the navy surfaces of the public site. */
export default function BrandLockup({ tagline = true }: { tagline?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <MedSyncMark compact />
      <span className="leading-tight">
        <span className="block text-lg font-bold tracking-tight text-white">
          MedSync <span className="text-teal">Billing</span>
        </span>
        {tagline && (
          <span className="block text-[11px] tracking-wide text-slate-400">Smarter billing. Better care.</span>
        )}
      </span>
    </span>
  );
}
