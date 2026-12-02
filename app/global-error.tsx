"use client";

import { useEffect } from "react";

/** The last resort, when the root layout itself fails. It can't use the site's styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "4rem 1.5rem", textAlign: "center", colorScheme: "light dark" }}>
        <title>Something went wrong | MedSync Billing</title>
        <h1>Something went wrong</h1>
        <p>MedSync couldn&apos;t be shown. If you were saving something, check whether it was saved before trying again.</p>
        <button type="button" onClick={() => retry()} style={{ font: "inherit", padding: "0.75rem 1.25rem" }}>Try again</button>
      </body>
    </html>
  );
}
