// Website › shared component (public website)
// What it does: Social media icons for the footer.
import type { SocialChannel } from "./content";

/** Simple line glyphs for the contact channels (lucide-react ships no brand icons). */
export default function SocialIcon({ channel, className = "size-5" }: { channel: SocialChannel; className?: string }) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (channel) {
    case "instagram":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
        </svg>
      );
    case "facebook":
      return (
        <svg {...common}>
          <path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8.5a.5.5 0 0 1 .5-.5Z" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg {...common}>
          <path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3.2 3.2Z" />
          <path d="M9 8.8c0 3.3 2.9 6.2 6.2 6.2l1.3-1.5-2-1.1-.9.8a4.6 4.6 0 0 1-2.8-2.8l.8-.9-1.1-2Z" />
        </svg>
      );
  }
}
