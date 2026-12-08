// Website › shared component (components › ai)
// What it does: A button that opens AI Chat with a question about the current record, ready to review and send.
import Link from "next/link";
import { Sparkles } from "lucide-react";

/**
 * Opens AI Chat with a question about this record ready to review and send. It
 * never sends anything by itself; MedBot then looks the record up with the
 * user's own permissions.
 */
export default function AskMedBot({ question, label = "Ask MedBot" }: { question: string; label?: string }) {
  return (
    <Link
      href={`/dashboard/ai-chat?ask=${encodeURIComponent(question)}`}
      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink transition hover:border-brand-blue/40 hover:bg-surface-muted"
    >
      <Sparkles className="size-4 text-brand-blue" aria-hidden="true" />
      {label}
    </Link>
  );
}
