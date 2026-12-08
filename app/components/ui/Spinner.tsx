// Website › shared component (components › ui)
// What it does: The loading spinner.
export default function Spinner({ size = "md", label }: { size?: "sm" | "md"; label?: string }) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`medsync-spinner inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${
        size === "sm" ? "size-4" : "size-6"
      }`}
    />
  );
}
