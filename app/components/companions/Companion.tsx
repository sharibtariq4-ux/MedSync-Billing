// Website › shared component (components › companions)
// What it does: Shows the active theme's decorative character, or nothing when the theme has none.
"use client";

import { useEffect, useState } from "react";
import { SUCCESS_EVENT, useLook } from "../../lib/effects";
import { skinDefinition } from "../../lib/themes";
import type { Skin } from "../../lib/api-client";
import AnimeCompanion from "./AnimeCompanion";
import RobotCompanion from "./RobotCompanion";

/**
 * The active theme's character in a decorative slot (welcome banner, AI chat, empty
 * states). Renders nothing in themes without one, when the user hides it, or at
 * motion "none". Never takes pointer events, so it can't cover controls.
 */
export default function Companion({ size = 120, className = "", patrol = false }: { size?: number; className?: string; patrol?: boolean }) {
  const look = useLook();
  const [reacting, setReacting] = useState(false);
  const kind = skinDefinition(look.skin as Skin).companion;

  useEffect(() => {
    if (!kind) return;
    let timer: number | undefined;
    const react = () => {
      setReacting(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setReacting(false), 1400);
    };
    window.addEventListener(SUCCESS_EVENT, react);
    return () => {
      window.removeEventListener(SUCCESS_EVENT, react);
      window.clearTimeout(timer);
    };
  }, [kind]);

  if (!kind || !look.companion || look.motion === "none") return null;
  return (
    <div
      aria-hidden="true"
      className={`medsync-companion pointer-events-none select-none ${patrol ? "medsync-companion--patrol" : ""} ${reacting ? "is-reacting" : ""} ${className}`}
    >
      {kind === "robot" ? <RobotCompanion size={size} /> : <AnimeCompanion size={size} />}
    </div>
  );
}
