import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Read the site address per request (NEXT_PUBLIC_SITE_URL, else the request's host), not at build time.
export const dynamic = "force-dynamic";

/** Public pages are crawlable; accounts, staff tools, billing and one-time links are not. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = await siteUrl();
  return {
    rules: [{
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/settings", "/studio", "/partner", "/contribute", "/artists/briefs", "/billing", "/login/verify", "/reset/", "/verify/", "/offline", "/goodbye"],
    }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
