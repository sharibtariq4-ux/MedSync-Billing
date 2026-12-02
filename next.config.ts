import path from "node:path";
import type { NextConfig } from "next";

// Server-only: where the NestJS API listens. The browser never calls it directly;
// it calls same-origin /api/v1/*, so auth cookies stay first-party and HttpOnly.
const apiOrigin = (process.env.MEDSYNC_API_ORIGIN ?? "http://127.0.0.1:4000").replace(/\/$/, "");

const production = process.env.NODE_ENV === "production";

// Pages are prerendered, so scripts can't carry a per-request nonce; Next.js's inline
// scripts need 'unsafe-inline'. Everything else is limited to this site.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${production ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
    // The dashboard verifies the session in the browser (AuthProvider → GET /auth/me)
    // before rendering any page, so its client pages can never pass instant-navigation
    // validation and the dev overlay flagged each one as a "dropped segment".
    // Validate only segments that opt in with `export const instant = true`.
    instantInsights: {
      validationLevel: "manual-warning",
    },
  },
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    // Routes renamed in Stage 3: the staff directory moved out of the patient portal.
    return [
      { source: "/dashboard/patient/patients", destination: "/dashboard/patients", permanent: true },
      { source: "/dashboard/patient/patients/:id", destination: "/dashboard/patients/:id", permanent: true },
      { source: "/dashboard/settings", destination: "/dashboard/settings/account", permanent: false },
      // Patient sign-up moved into the patient portal.
      { source: "/register", destination: "/portal/patient/register", permanent: false },
    ];
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiOrigin}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          // Browsers ignore this over plain http, so a local production build still opens.
          ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
