import { siteUrl } from "@/lib/site";
import { index } from "@/lib/sitemap";

/** Sitemap index: one entry per file of up to 10,000 URLs. */
export async function GET() {
  return new Response(index(await siteUrl()), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
