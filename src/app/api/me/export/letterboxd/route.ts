import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { toCsv } from "@/lib/import-core";

/**
 * Diary or watchlist in Letterboxd's import format (Title, Year, tmdbID, imdbID, Rating, WatchedDate, Rewatch, Review).
 * A review goes on the first diary entry for its title on or after the day it was written, else on the latest entry.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const what = new URL(req.url).searchParams.get("what") === "watchlist" ? "watchlist" : "diary";
  let rows: (string | number | null)[][];
  if (what === "watchlist") {
    const items = all<{ title: string; year: number; tmdb_id: number | null; imdb_id: string | null; kind: string }>(
      "SELECT f.title, f.year, f.tmdb_id, f.imdb_id, f.kind FROM watchlist w JOIN films f ON f.id = w.film_id WHERE w.user_id = ? ORDER BY w.added_at", user.id,
    );
    rows = [["Title", "Year", "tmdbID", "imdbID"], ...items.map((f) => [f.title, f.year, f.kind === "film" ? f.tmdb_id : null, f.imdb_id])];
  } else {
    const logs = all<{ film_id: number; title: string; year: number; tmdb_id: number | null; imdb_id: string | null; kind: string; rating: number | null; watched_on: string; rewatch: number }>(
      `SELECT l.film_id, f.title, f.year, f.tmdb_id, f.imdb_id, f.kind, l.rating, l.watched_on, l.rewatch
       FROM logs l JOIN films f ON f.id = l.film_id WHERE l.user_id = ? ORDER BY l.watched_on, l.id`, user.id,
    );
    const reviews = all<{ film_id: number; body: string; day: string }>("SELECT film_id, body, date(created_at) day FROM reviews WHERE user_id = ? ORDER BY created_at", user.id);
    const reviewAt = new Map<number, string>(); // log index → review text
    for (const r of reviews) {
      const mine = logs.map((l, i) => [l, i] as const).filter(([l, i]) => l.film_id === r.film_id && !reviewAt.has(i));
      const target = mine.find(([l]) => l.watched_on >= r.day) ?? mine.at(-1);
      if (target) reviewAt.set(target[1], r.body);
    }
    rows = [
      ["Title", "Year", "tmdbID", "imdbID", "Rating", "WatchedDate", "Rewatch", "Review"],
      ...logs.map((l, i) => [l.title, l.year, l.kind === "film" ? l.tmdb_id : null, l.imdb_id, l.rating, l.watched_on, l.rewatch ? "true" : "", reviewAt.get(i) ?? ""]),
    ];
  }
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="kisahkisah-${user.username}-${what}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
