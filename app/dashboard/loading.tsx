import Spinner from "../components/ui/Spinner";

/** Shown inside the workspace (menu stays put) while the next page loads. */
export default function Loading() {
  return (
    <div className="flex justify-center py-20 text-brand-blue">
      <Spinner label="Loading page" />
    </div>
  );
}
