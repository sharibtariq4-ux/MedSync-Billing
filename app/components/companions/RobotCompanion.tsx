// Website › shared component (components › companions)
// What it does: The robot character drawn for one of the visual themes.
/**
 * Unit-7, MedSync's original robot companion. Pure SVG animated by CSS
 * (styles/companions.css): it hovers, scans with its eye and walks a short patrol,
 * and hops when the app reports a success. Decorative only.
 */
export default function RobotCompanion({ size = 120 }: { size?: number }) {
  return (
    <svg className="medsync-robot" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="robot-shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e6f2f5" />
          <stop offset="1" stopColor="#9fb4bf" />
        </linearGradient>
        <radialGradient id="robot-eye" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="var(--medsync-orb-a)" />
          <stop offset="1" stopColor="var(--medsync-orb-b)" stopOpacity="0.2" />
        </radialGradient>
      </defs>
      <ellipse className="medsync-robot__shadow" cx="60" cy="112" rx="22" ry="4" fill="currentColor" opacity="0.25" />
      <g className="medsync-robot__body">
        {/* antenna */}
        <line x1="60" y1="14" x2="60" y2="24" stroke="#9fb4bf" strokeWidth="3" strokeLinecap="round" />
        <circle className="medsync-robot__beacon" cx="60" cy="11" r="4" fill="var(--medsync-orb-a)" />
        {/* head */}
        <rect x="34" y="24" width="52" height="38" rx="14" fill="url(#robot-shell)" stroke="#5f7684" strokeWidth="1.5" />
        <rect x="40" y="31" width="40" height="22" rx="9" fill="#0b1820" />
        <g className="medsync-robot__eye">
          <circle cx="60" cy="42" r="7" fill="url(#robot-eye)" />
        </g>
        <rect className="medsync-robot__scan" x="42" y="41" width="36" height="2" rx="1" fill="var(--medsync-orb-a)" opacity="0.7" />
        {/* ear lights */}
        <rect x="30" y="38" width="5" height="10" rx="2" fill="#5f7684" />
        <rect x="85" y="38" width="5" height="10" rx="2" fill="#5f7684" />
        {/* torso */}
        <rect x="42" y="64" width="36" height="28" rx="10" fill="url(#robot-shell)" stroke="#5f7684" strokeWidth="1.5" />
        <path d="M54 76 h4 v-4 h4 v4 h4 v4 h-4 v4 h-4 v-4 h-4z" fill="var(--medsync-orb-a)" opacity="0.9" />
        {/* arms */}
        <rect className="medsync-robot__arm medsync-robot__arm--left" x="32" y="66" width="8" height="20" rx="4" fill="#9fb4bf" />
        <rect className="medsync-robot__arm medsync-robot__arm--right" x="80" y="66" width="8" height="20" rx="4" fill="#9fb4bf" />
        {/* legs */}
        <rect className="medsync-robot__leg medsync-robot__leg--left" x="47" y="92" width="9" height="14" rx="4" fill="#7f97a3" />
        <rect className="medsync-robot__leg medsync-robot__leg--right" x="64" y="92" width="9" height="14" rx="4" fill="#7f97a3" />
      </g>
    </svg>
  );
}
