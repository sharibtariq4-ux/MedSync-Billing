// Website › shared component (components › companions)
// What it does: The character drawn for one of the visual themes.
/**
 * Mira, MedSync's original chibi-style mascot (a nurse-engineer with a data visor).
 * Pure SVG animated by CSS (styles/companions.css): she floats, blinks, her hair
 * sways, and she waves when the app reports a success. Decorative only.
 */
export default function AnimeCompanion({ size = 120 }: { size?: number }) {
  return (
    <svg className="medsync-mira" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="mira-hair" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#f472b6" />
        </linearGradient>
        <linearGradient id="mira-coat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4e1f5" />
        </linearGradient>
      </defs>
      <ellipse className="medsync-mira__shadow" cx="60" cy="114" rx="20" ry="3.5" fill="currentColor" opacity="0.22" />
      <g className="medsync-mira__body">
        {/* back hair */}
        <path className="medsync-mira__hair-back" d="M30 50 C26 80 34 96 44 98 L76 98 C86 96 94 80 90 50 Z" fill="url(#mira-hair)" />
        {/* coat */}
        <path d="M38 80 C38 72 46 68 60 68 C74 68 82 72 82 80 L84 104 L36 104 Z" fill="url(#mira-coat)" stroke="#c9c2ea" strokeWidth="1.2" />
        <path d="M60 70 L56 104 M60 70 L64 104" stroke="#c9c2ea" strokeWidth="1" />
        <rect x="66" y="80" width="10" height="7" rx="1.5" fill="var(--medsync-orb-a)" opacity="0.85" />
        {/* arms; the right one waves */}
        <path d="M40 76 Q32 88 38 98" stroke="url(#mira-coat)" strokeWidth="8" strokeLinecap="round" fill="none" />
        <g className="medsync-mira__wave">
          <path d="M80 76 Q90 70 92 60" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" fill="none" />
          <circle cx="92" cy="58" r="4.5" fill="#ffe4d6" />
        </g>
        {/* head */}
        <circle cx="60" cy="46" r="24" fill="#ffe4d6" />
        {/* fringe */}
        <path className="medsync-mira__fringe" d="M35 46 C34 26 48 18 60 18 C74 18 87 26 85 46 C80 36 72 32 66 34 C62 30 52 30 46 36 C42 38 38 42 35 46 Z" fill="url(#mira-hair)" />
        {/* visor */}
        <path d="M40 40 Q60 34 80 40" stroke="var(--medsync-orb-a)" strokeWidth="2.5" fill="none" opacity="0.9" />
        {/* eyes */}
        <g className="medsync-mira__eyes">
          <ellipse cx="51" cy="50" rx="4.2" ry="5.2" fill="#3b2a5a" />
          <ellipse cx="69" cy="50" rx="4.2" ry="5.2" fill="#3b2a5a" />
          <circle cx="52.4" cy="48.2" r="1.5" fill="#ffffff" />
          <circle cx="70.4" cy="48.2" r="1.5" fill="#ffffff" />
        </g>
        {/* blush and smile */}
        <ellipse cx="45" cy="57" rx="3.5" ry="2" fill="#f9a8d4" opacity="0.7" />
        <ellipse cx="75" cy="57" rx="3.5" ry="2" fill="#f9a8d4" opacity="0.7" />
        <path d="M56 58 Q60 61.5 64 58" stroke="#b4537a" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        {/* hair clip */}
        <path d="M77 28 l3 3 l3-3 l-3-3z" fill="var(--medsync-orb-b)" />
      </g>
    </svg>
  );
}
