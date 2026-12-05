import "server-only";
import { all, one } from "./db";
import { aggregate, blend, cooccurrence, type Meta, type Reason, type Scored } from "./recommend-core";

const LIKED = "(rating >= 3.5 OR liked = 1)";
const TTL = 15 * 60_000;
const cache = new Map<string, { at: number; value: unknown }>();
function cached<T>(key: string, fn: () => T): T {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = fn();
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const META = "SELECT f.id, f.director, f.genres, f.country, f.year, f.kind FROM films f";

/** Titles like this one: "fans also loved" blended with director/genre/country similarity. */
export function moreLikeThis(filmId: number, limit = 8): Scored[] {
  return cached(`mlt:${filmId}:${limit}`, () => {
    const seed = one<Meta>(`${META} WHERE f.id = ?`, filmId);
    if (!seed) return [];
    const nA = one<{ n: number }>(`SELECT COUNT(DISTINCT user_id) n FROM logs WHERE film_id = ? AND ${LIKED}`, filmId)!.n;
    const co = all<{ film_id: number; co: number; pop: number }>(
      `WITH fans AS (SELECT DISTINCT user_id FROM logs WHERE film_id = ? AND ${LIKED})
       SELECT l.film_id, COUNT(DISTINCT l.user_id) co, COALESCE(s.log_count, 1) pop
       FROM logs l JOIN fans USING (user_id) LEFT JOIN film_stats s ON s.film_id = l.film_id
       WHERE l.film_id != ? AND ${LIKED.replace(/rating|liked/g, (c) => `l.${c}`)}
       GROUP BY l.film_id ORDER BY co DESC LIMIT 150`,
      filmId, filmId,
    );
    const fans = new Map(co.map((r) => [r.film_id, cooccurrence(r.co, nA, r.pop)]));
    // Normalise the fans signal to 0..1 so it blends with content similarity.
    const top = Math.max(0, ...fans.values());
    if (top > 0) for (const [k, v] of fans) fans.set(k, v / top);
    const director = seed.director.split(/\s*&\s*/)[0];
    const genre = seed.genres.split(",")[0] ?? "";
    const content = all<{ id: number }>(
      `SELECT f.id FROM films f LEFT JOIN film_stats s ON s.film_id = f.id
       WHERE f.id != ? AND (f.director LIKE ? OR ((',' || f.genres || ',') LIKE ? AND f.country = ?))
       ORDER BY COALESCE(s.log_count, 0) DESC LIMIT 150`,
      filmId, `%${director}%`, `%,${genre},%`, seed.country,
    ).map((r) => r.id);
    const ids = [...new Set([...fans.keys(), ...content])];
    if (!ids.length) return [];
    const metas = all<Meta>(`${META} WHERE f.id IN (${ids.join(",")})`);
    return blend(seed, fans, metas, nA, limit);
  });
}

export type ForYou = { id: number; because: string; genre?: boolean };

/** Personal picks from what this member loved; empty for members with no signal yet. */
export function forYou(userId: number, limit = 12): ForYou[] {
  return cached(`fy:${userId}:${limit}`, () => {
    const seeds = all<{ id: number; title: string; weight: number }>(
      `SELECT f.id, f.title, MAX(w) weight FROM (
         SELECT film_id, 2.0 w, 0 t FROM favorites WHERE user_id = ?1
         UNION ALL
         SELECT film_id, 1 + COALESCE(rating, 4) - 3.5, julianday(watched_on) t FROM logs WHERE user_id = ?1 AND ${LIKED}
         UNION ALL
         SELECT film_id, 1.5, julianday(created_at) t FROM taste_seeds WHERE user_id = ?1
       ) x JOIN films f ON f.id = x.film_id GROUP BY f.id ORDER BY MAX(x.t) DESC LIMIT 12`,
      userId,
    );
    if (!seeds.length) return byGenres(userId, limit);
    const seen = new Set(all<{ id: number }>("SELECT film_id id FROM logs WHERE user_id = ?1 UNION SELECT film_id FROM watchlist WHERE user_id = ?1", userId).map((r) => r.id));
    const neighbours = new Map(seeds.map((s) => [s.id, moreLikeThis(s.id, 20)]));
    const picks = aggregate(seeds, neighbours, seen, limit).map(({ id, because }) => ({ id, because }));
    return picks.length ? picks : byGenres(userId, limit);
  });
}

export function reasonLabel(r: Reason, t: (k: "rec.fans" | "rec.director" | "rec.genre", v?: Record<string, string>) => string): string {
  return r.kind === "director" ? t("rec.director", { name: r.detail ?? "" }) : r.kind === "genre" ? t("rec.genre", { genre: r.detail ?? "" }) : t("rec.fans");
}

/** Cold start: popular titles in the genres a new member picked, not yet seen. */
function byGenres(userId: number, limit: number): ForYou[] {
  const genres = (one<{ g: string }>("SELECT fav_genres g FROM users WHERE id = ?", userId)?.g ?? "").split(",").filter(Boolean).slice(0, 5);
  if (!genres.length) return [];
  return all<{ id: number; genre: string }>(
    `SELECT f.id, ? genre FROM films f JOIN film_stats s ON s.film_id = f.id
     WHERE (${genres.map(() => "(',' || f.genres || ',') LIKE ?").join(" OR ")})
       AND f.id NOT IN (SELECT film_id FROM logs WHERE user_id = ?) ORDER BY s.log_count DESC LIMIT ?`,
    genres[0], ...genres.map((g) => `%,${g},%`), userId, limit,
  ).map((r) => ({ id: r.id, because: r.genre, genre: true }));
}
