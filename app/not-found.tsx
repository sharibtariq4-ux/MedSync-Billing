import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto my-16 max-w-lg px-5 text-center">
      <h1 className="text-2xl font-bold text-ink">Page not found</h1>
      <p className="mt-2 text-sm leading-6 text-ink-muted">This page doesn&apos;t exist or has moved. Check the address, or start from one of these.</p>
      <div className="mt-6 flex justify-center gap-6 text-sm font-semibold">
        <Link href="/" className="text-brand-blue hover:text-teal">Home</Link>
        <Link href="/dashboard" className="text-brand-blue hover:text-teal">Dashboard</Link>
      </div>
    </main>
  );
}
