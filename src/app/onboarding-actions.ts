"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { all, one, run } from "@/lib/db";
import { GENRES } from "@/lib/catalog";

const GENRE_LIST: readonly string[] = GENRES;

export async function saveGenres(genres: string[]) {
  const user = await requireUser("/welcome");
  const clean = [...new Set(genres)].filter((g) => GENRE_LIST.includes(g)).slice(0, 8);
  run("UPDATE users SET fav_genres = ? WHERE id = ?", clean.join(","), user.id);
}

/** Mark or unmark a film you love (up to 20). Seeds recommendations; doesn't touch the diary. */
export async function toggleSeed(filmId: number): Promise<{ on: boolean; count: number }> {
  const user = await requireUser("/welcome");
  if (!one("SELECT 1 x FROM films WHERE id = ?", filmId)) return { on: false, count: seedCount(user.id) };
  const removed = run("DELETE FROM taste_seeds WHERE user_id = ? AND film_id = ?", user.id, filmId).changes;
  if (!removed && seedCount(user.id) < 20) run("INSERT OR IGNORE INTO taste_seeds (user_id, film_id) VALUES (?, ?)", user.id, filmId);
  return { on: !removed, count: seedCount(user.id) };
}

const seedCount = (userId: number) => one<{ n: number }>("SELECT COUNT(*) n FROM taste_seeds WHERE user_id = ?", userId)!.n;

export type PersonSuggestion = { id: number; username: string; display_name: string; avatar_item: string; overlap: number; reviews: number };

/** People who loved the same films you picked; falls back to the most active reviewers. */
export async function suggestPeople(): Promise<PersonSuggestion[]> {
  const user = await requireUser("/welcome");
  const people = all<PersonSuggestion>(
    `SELECT u.id, u.username, u.display_name, u.avatar_item, COUNT(DISTINCT l.film_id) overlap,
       (SELECT COUNT(*) FROM reviews WHERE user_id = u.id) reviews
     FROM logs l JOIN users u ON u.id = l.user_id
     WHERE l.film_id IN (SELECT film_id FROM taste_seeds WHERE user_id = ?1) AND (l.rating >= 3.5 OR l.liked = 1)
       AND u.id != ?1 AND u.suspended_at IS NULL AND u.deleted_at IS NULL
       AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
     GROUP BY u.id ORDER BY overlap DESC, reviews DESC LIMIT 6`,
    user.id,
  );
  if (people.length >= 3) return people;
  const seen = new Set(people.map((p) => p.id));
  const active = all<PersonSuggestion>(
    `SELECT u.id, u.username, u.display_name, u.avatar_item, 0 overlap, COUNT(r.id) reviews
     FROM users u JOIN reviews r ON r.user_id = u.id
     WHERE u.id != ?1 AND u.suspended_at IS NULL AND u.deleted_at IS NULL AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
     GROUP BY u.id ORDER BY reviews DESC LIMIT 6`,
    user.id,
  );
  return [...people, ...active.filter((p) => !seen.has(p.id))].slice(0, 6);
}

export async function finishOnboarding() {
  const user = await requireUser("/welcome");
  run("UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE id = ?", user.id);
  revalidatePath("/");
  redirect("/");
}
