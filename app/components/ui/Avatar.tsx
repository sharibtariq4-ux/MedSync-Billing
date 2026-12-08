// Website › shared component (components › ui)
// What it does: A person's picture or initials.
"use client";

import { useState } from "react";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toUpperCase();
}

/**
 * Profile picture, falling back to initials when there is no picture or it
 * can't be loaded. Pictures are served by an authenticated, same-origin route.
 */
export default function Avatar({ name, src, size = 36 }: { name: string; src?: string | null; size?: number }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className="relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-teal to-brand-blue font-semibold text-white ring-2 ring-white/70 dark:ring-white/10"
    >
      {showImage ? (
        // Authenticated, versioned same-origin URL; next/image optimization would proxy it without cookies.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src!}
          alt=""
          width={size}
          height={size}
          className="size-full object-cover"
          onError={() => setFailedSrc(src!)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
