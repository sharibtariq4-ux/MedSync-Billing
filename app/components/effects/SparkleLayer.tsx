// Website › shared component (components › effects)
// What it does: Small visual effects for some themes after a button press or a confirmed success.
"use client";

import { useEffect } from "react";
import { SUCCESS_EVENT } from "../../lib/effects";

const MAX_SPARKS = 8;
const SPARK_MS = 600;

/**
 * Interaction effects for visual themes: a small burst of sparks where a button is
 * pressed, and a brief luminous pulse after a confirmed success. One delegated
 * listener, a handful of short-lived elements, CSS animations only. Inactive in the
 * classic theme and at Reduced or No motion.
 */
export default function SparkleLayer() {
  useEffect(() => {
    const root = document.documentElement;
    const active = () => root.dataset.skin !== undefined && root.dataset.skin !== "none" && (root.dataset.motion === "full" || root.dataset.motion === "subtle");

    const onPointerDown = (event: PointerEvent) => {
      if (!active() || event.button !== 0) return;
      const target = (event.target as Element | null)?.closest("button, a[role='button'], .medsync-primary-action");
      if (!target || (target as HTMLButtonElement).disabled) return;
      const count = root.dataset.motion === "full" ? MAX_SPARKS : 4;
      for (let index = 0; index < count; index += 1) {
        const spark = document.createElement("span");
        spark.className = "medsync-spark";
        const angle = (Math.PI * 2 * index) / count + Math.random() * 0.6;
        const distance = 14 + Math.random() * 18;
        spark.style.left = `${event.clientX}px`;
        spark.style.top = `${event.clientY}px`;
        spark.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
        spark.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);
        document.body.appendChild(spark);
        window.setTimeout(() => spark.remove(), SPARK_MS);
      }
    };

    const onSuccess = () => {
      if (!active()) return;
      const pulse = document.createElement("span");
      pulse.className = "medsync-success-pulse";
      document.body.appendChild(pulse);
      window.setTimeout(() => pulse.remove(), 900);
    };

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener(SUCCESS_EVENT, onSuccess);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener(SUCCESS_EVENT, onSuccess);
    };
  }, []);

  return null;
}
