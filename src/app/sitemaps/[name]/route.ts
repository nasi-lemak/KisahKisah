import { siteUrl } from "@/lib/site";
import { entries, urlset, type Kind } from "@/lib/sitemap";

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const m = /^(pages|films|reviews|lists|people)(?:-(\d{1,4}))?\.xml$/.exec((await params).name);
  if (!m) return new Response("Not found", { status: 404 });
  const list = entries(m[1] as Kind | "pages", Number(m[2] ?? 0));
  if (!list.length && m[1] !== "pages" && Number(m[2] ?? 0) > 0) return new Response("Not found", { status: 404 });
  return new Response(urlset(await siteUrl(), list), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
