import Spinner from "./components/ui/Spinner";

/** Shown at once while a page loads, so a click never looks like it did nothing. */
export default function Loading() {
  return (
    <div className="flex min-h-[50vh] flex-1 items-center justify-center text-brand-blue">
      <Spinner label="Loading page" />
    </div>
  );
}
