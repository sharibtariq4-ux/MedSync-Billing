/** MedBot's luminous teal-blue identity, used wherever the AI assistant appears. */
export default function MedBotOrb({ size = 72, label }: { size?: number; label?: string }) {
  return (
    <span
      className="medsync-ai-orb"
      style={{ "--orb-size": `${size}px` } as React.CSSProperties}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="medsync-ai-orb__core" />
      <span className="medsync-ai-orb__ring" />
      <span className="medsync-ai-orb__ring medsync-ai-orb__ring--two" />
      <span className="medsync-ai-orb__spark medsync-ai-orb__spark--one" />
      <span className="medsync-ai-orb__spark medsync-ai-orb__spark--two" />
    </span>
  );
}
