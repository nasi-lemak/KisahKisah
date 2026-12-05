import "server-only";
import { all, one } from "./db";
import { allEvents } from "./events";

/** Sitemaps are split into files of at most CHUNK URLs (Google allows 50,000 per file). */
export const CHUNK = 10000;

export type Kind = "films" | "reviews" | "lists" | "people";
type Entry = { loc: string; lastmod?: string | null; freq: string; priority: number };

const VISIBLE_REVIEW = "r.hidden_at IS NULL AND u.suspended_at IS NULL AND u.deleted_at IS NULL";
const VISIBLE_LIST = "l.visibility = 'public' AND l.hidden_at IS NULL AND u.suspended_at IS NULL AND u.deleted_at IS NULL";

export function counts(): Record<Kind, number> {
  const n = (sql: string) => one<{ n: number }>(sql)!.n;
  return {
    films: n("SELECT COUNT(*) n FROM films"),
    reviews: n(`SELECT COUNT(*) n FROM reviews r JOIN users u ON u.id = r.user_id WHERE ${VISIBLE_REVIEW}`),
    lists: n(`SELECT COUNT(*) n FROM lists l JOIN users u ON u.id = l.user_id WHERE ${VISIBLE_LIST}`),
    people: n("SELECT COUNT(*) n FROM users WHERE suspended_at IS NULL AND deleted_at IS NULL"),
  };
}

const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : null);

export function entries(kind: Kind | "pages", page: number): Entry[] {
  const off = page * CHUNK;
  switch (kind) {
    case "pages":
      return [
        ...["/", "/films", "/events", "/lists", "/community", "/collections", "/advertise", "/about", "/achievements"].map((p) => ({ loc: p, freq: "daily", priority: p === "/" ? 1 : 0.6 })),
        ...allEvents().filter((e) => !e.markets?.length).map((e) => ({ loc: `/events/${e.id}`, freq: "weekly", priority: 0.5 })),
      ];
    case "films":
      return all<{ slug: string }>("SELECT slug FROM films ORDER BY id LIMIT ? OFFSET ?", CHUNK, off).map((f) => ({ loc: `/film/${f.slug}`, freq: "weekly", priority: 0.8 }));
    case "reviews":
      return all<{ id: number; created_at: string }>(`SELECT r.id, r.created_at FROM reviews r JOIN users u ON u.id = r.user_id WHERE ${VISIBLE_REVIEW} ORDER BY r.id LIMIT ? OFFSET ?`, CHUNK, off)
        .map((r) => ({ loc: `/review/${r.id}`, lastmod: day(r.created_at), freq: "monthly", priority: 0.5 }));
    case "lists":
      return all<{ id: number; updated: string | null }>(`SELECT l.id, COALESCE(l.updated_at, l.created_at) updated FROM lists l JOIN users u ON u.id = l.user_id WHERE ${VISIBLE_LIST} ORDER BY l.id LIMIT ? OFFSET ?`, CHUNK, off)
        .map((l) => ({ loc: `/lists/${l.id}`, lastmod: day(l.updated), freq: "weekly", priority: 0.5 }));
    case "people":
      return all<{ username: string }>("SELECT username FROM users WHERE suspended_at IS NULL AND deleted_at IS NULL ORDER BY id LIMIT ? OFFSET ?", CHUNK, off)
        .map((u) => ({ loc: `/u/${u.username}`, freq: "weekly", priority: 0.4 }));
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function urlset(base: string, list: Entry[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${list
    .map((e) => `<url><loc>${esc(base + e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}<changefreq>${e.freq}</changefreq><priority>${e.priority}</priority></url>`)
    .join("\n")}\n</urlset>\n`;
}

export function index(base: string): string {
  const c = counts();
  const files = ["pages", ...(Object.keys(c) as Kind[]).flatMap((k) => Array.from({ length: Math.max(1, Math.ceil(c[k] / CHUNK)) }, (_, i) => `${k}-${i}`))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files
    .map((f) => `<sitemap><loc>${esc(`${base}/sitemaps/${f}.xml`)}</loc></sitemap>`)
    .join("\n")}\n</sitemapindex>\n`;
}
