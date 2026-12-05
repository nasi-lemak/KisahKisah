import type { MetadataRoute } from "next";
import { all } from "@/lib/db";
import { allEvents } from "@/lib/events";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

const iso = (d: string | null | undefined) => (d ? new Date(d.replace(" ", "T") + (d.includes("Z") ? "" : "Z")) : undefined);

/** Every public page search engines should know about. Hidden, private and suspended content is left out. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const b = await siteUrl();
  const pages: MetadataRoute.Sitemap = ["/", "/films", "/events", "/lists", "/community", "/collections", "/advertise", "/about", "/achievements"].map((p) => ({
    url: `${b}${p}`, changeFrequency: "daily", priority: p === "/" ? 1 : 0.6,
  }));
  const films = all<{ slug: string; last: string | null }>(
    "SELECT f.slug, (SELECT MAX(created_at) FROM logs WHERE film_id = f.id) last FROM films f ORDER BY f.id",
  ).map((f) => ({ url: `${b}/film/${f.slug}`, lastModified: iso(f.last), changeFrequency: "weekly" as const, priority: 0.8 }));
  const reviews = all<{ id: number; created_at: string }>(
    `SELECT r.id, r.created_at FROM reviews r JOIN users u ON u.id = r.user_id
     WHERE r.hidden_at IS NULL AND u.suspended_at IS NULL AND u.deleted_at IS NULL ORDER BY r.id DESC LIMIT 20000`,
  ).map((r) => ({ url: `${b}/review/${r.id}`, lastModified: iso(r.created_at), changeFrequency: "monthly" as const, priority: 0.5 }));
  const lists = all<{ id: number; updated: string | null }>(
    `SELECT l.id, COALESCE(l.updated_at, l.created_at) updated FROM lists l JOIN users u ON u.id = l.user_id
     WHERE l.visibility = 'public' AND l.hidden_at IS NULL AND u.suspended_at IS NULL AND u.deleted_at IS NULL`,
  ).map((l) => ({ url: `${b}/lists/${l.id}`, lastModified: iso(l.updated), changeFrequency: "weekly" as const, priority: 0.5 }));
  const people = all<{ username: string }>("SELECT username FROM users WHERE suspended_at IS NULL AND deleted_at IS NULL")
    .map((u) => ({ url: `${b}/u/${u.username}`, changeFrequency: "weekly" as const, priority: 0.4 }));
  const events = allEvents().filter((e) => !e.markets?.length).map((e) => ({ url: `${b}/events/${e.id}`, changeFrequency: "weekly" as const, priority: 0.5 }));
  return [...pages, ...films, ...reviews, ...lists, ...events, ...people];
}
