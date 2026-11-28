import path from "node:path";
import type { NextConfig } from "next";

// Server-only: where the NestJS API listens. The browser never calls it directly;
// it calls same-origin /api/v1/*, so auth cookies stay first-party and HttpOnly.
const apiOrigin = (process.env.MEDSYNC_API_ORIGIN ?? "http://127.0.0.1:4000").replace(/\/$/, "");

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
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
