import { all } from "@/lib/db";
import { db } from "@/lib/db";
import { country } from "@/lib/regions";
import { searchFilmIds } from "@/lib/search-core";

/** Title search for pickers (add to catalogue, emoji riddle, box office…). Empty query = most-logged titles. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 80).trim();
  const limit = Math.max(1, Math.min(12, Number(url.searchParams.get("limit")) || 8));
  type Row = { id: number; slug: string; title: string; original_title: string | null; year: number; country: string; kind: string };
  let rows: Row[];
  if (q) {
    const ids = searchFilmIds(db(), q, limit);
    rows = ids.length ? all<Row>(`SELECT id, slug, title, original_title, year, country, kind FROM films WHERE id IN (${ids.join(",")})`) : [];
    const pos = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  } else {
    rows = all<Row>(
      "SELECT f.id, f.slug, f.title, f.original_title, f.year, f.country, f.kind FROM films f JOIN film_stats s ON s.film_id = f.id ORDER BY s.log_count DESC LIMIT ?",
      limit,
    );
  }
  return Response.json(rows.map((r) => ({ ...r, flag: country(r.country)?.flag ?? "" })), { headers: { "cache-control": "public, max-age=60" } });
}
