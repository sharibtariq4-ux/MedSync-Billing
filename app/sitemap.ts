/**
 * /sitemap.xml for search engines. Lists only the public website pages. Sign-in, sign-up,
 * account and portal pages (/portal, /dashboard) are left out on purpose.
 */
import type { MetadataRoute } from "next";

export const SITE_URL = "https://medsync-billing.vercel.app";

const PUBLIC_PAGES: { path: string; changeFrequency: "weekly" | "monthly"; priority: number }[] = [
  { path: "", changeFrequency: "weekly", priority: 1 },
  { path: "/features", changeFrequency: "monthly", priority: 0.9 },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.9 },
  { path: "/about", changeFrequency: "monthly", priority: 0.7 },
  { path: "/security", changeFrequency: "monthly", priority: 0.7 },
  { path: "/demo", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contact", changeFrequency: "monthly", priority: 0.6 },
  { path: "/learn", changeFrequency: "monthly", priority: 0.6 },
  { path: "/first-aid", changeFrequency: "monthly", priority: 0.5 },
  { path: "/ask", changeFrequency: "monthly", priority: 0.5 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((page) => ({
    url: `${SITE_URL}${page.path}`,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
