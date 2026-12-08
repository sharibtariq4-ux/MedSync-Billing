// Website › shared component (public website)
// What it does: The floating question button on every public page.
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircleQuestion } from "lucide-react";

/** Stays in the corner of every public page while scrolling, and opens the question page. */
export default function MessageButton() {
  const pathname = usePathname();
  if (pathname === "/ask") return null;
  return (
    <Link
      href="/ask"
      aria-label="Ask us a question"
      className="medsync-primary-action fixed bottom-5 right-5 z-40 inline-flex h-14 items-center gap-2.5 rounded-full px-4 text-sm font-semibold text-white shadow-2xl shadow-navy-deep/40 sm:bottom-7 sm:right-7 sm:px-5 print:hidden"
    >
      <MessageCircleQuestion className="size-6" aria-hidden="true" />
      <span className="hidden sm:inline">Ask a question</span>
    </Link>
  );
}
