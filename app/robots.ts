/**
 * /robots.txt for search engines. Public pages may be crawled; portals, sign-in links and the
 * API may not. Points to the sitemap in app/sitemap.ts.
 */
import type { MetadataRoute } from "next";
import { SITE_URL } from "./sitemap";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard/", "/portal/", "/api/", "/invite/", "/checkout", "/setup", "/kiosk", "/queue"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
