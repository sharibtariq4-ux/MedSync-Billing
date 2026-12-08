// Website › shared component (components › auth)
// What it does: The Sign in / Sign up tabs on the portal sign-in pages.
import Link from "next/link";

/** Login / Sign up switch at the top of a portal's sign-in card. */
export default function AuthTabs({
  active,
  loginHref,
  registerHref,
  registerLabel = "Sign up",
}: {
  active: "login" | "register";
  loginHref: string;
  registerHref: string;
  registerLabel?: string;
}) {
  const tabs = [
    { key: "login", label: "Log in", href: loginHref },
    { key: "register", label: registerLabel, href: registerHref },
  ] as const;

  return (
    <nav aria-label="Account" className="mb-8 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-surface-muted p-1">
      {tabs.map((tab) => {
        const current = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            replace
            aria-current={current ? "page" : undefined}
            className={`rounded-xl px-4 py-2.5 text-center text-sm font-semibold transition ${
              current ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-ink-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
