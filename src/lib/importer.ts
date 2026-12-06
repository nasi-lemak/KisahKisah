import "server-only";
import { all, one, run, tx } from "./db";
import { buildPlan, matcher, stripLinks, unzip, type Plan, type TitleRef } from "./import-core";
import { fetchTitle, findByImdb, searchTmdb, tmdbConfigured, upsertTitle } from "./tmdb";
import { fold } from "./search-core";
import { isNewAccount } from "./antispam-core";
import { notify } from "./rewards";

export const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_ROWS = 20_000;

export type ImportJob = { id: number; user_id: number; source: string; status: string; created_at: string; done_at: string | null; result: string | null };
export type ImportSummary = { job: ImportJob; plan: Plan; titles: { matched: number; found: number; missing: number; pending: number }; missing: { name: string; year: number | null }[] };

/** Read an upload (Letterboxd ZIP, or one or more CSVs) into a job waiting for review. */
export function createImport(userId: number, uploads: { name: string; data: Buffer }[]): { id?: number; error?: string } {
  const files = new Map<string, string>();
  try {
    for (const u of uploads) {
      if (u.data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        for (const [name, buf] of unzip(u.data)) if (name.toLowerCase().endsWith(".csv")) files.set(name, buf.toString("utf8"));
      } else if (u.name.toLowerCase().endsWith(".csv")) files.set(u.name, u.data.toString("utf8"));
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!files.size) return { error: "Choose your Letterboxd export (.zip) or a CSV file from Letterboxd or IMDb." };
  const plan = buildPlan(files, new Date().toISOString().slice(0, 10));
  if (!plan.logs.length && !plan.watchlist.length) return { error: "We couldn't find any films in that file. Is it a Letterboxd or IMDb export?" };
  if (plan.logs.length + plan.watchlist.length > MAX_ROWS) return { error: `That's more than ${MAX_ROWS.toLocaleString()} entries. Split it into smaller files.` };

  const find = matcher(all("SELECT id, title, original_title, year, imdb_id FROM films"));
  return tx(() => {
    const id = Number(run("INSERT INTO import_jobs (user_id, source, plan) VALUES (?,?,?)", userId, plan.source, JSON.stringify(plan)).lastInsertRowid);
    const ins = "INSERT INTO import_titles (job_id, key, name, year, imdb, film_id, state) VALUES (?,?,?,?,?,?,?)";
    for (const t of plan.titles) {
      const filmId = find(t);
      run(ins, id, t.key, t.name, t.year, t.imdb ?? null, filmId, filmId ? "matched" : tmdbConfigured() ? "pending" : "missing");
    }
    return { id };
  });
}

export function importJob(id: number, userId: number): ImportJob | undefined {
  return one<ImportJob>("SELECT id, user_id, source, status, created_at, done_at, result FROM import_jobs WHERE id = ? AND user_id = ?", id, userId);
}

export function importSummary(id: number, userId: number): ImportSummary | null {
  const job = importJob(id, userId);
  if (!job) return null;
  const plan = JSON.parse(one<{ plan: string }>("SELECT plan FROM import_jobs WHERE id = ?", id)!.plan) as Plan;
  const counts = Object.fromEntries(all<{ state: string; n: number }>("SELECT state, COUNT(*) n FROM import_titles WHERE job_id = ? GROUP BY state", id).map((r) => [r.state, r.n]));
  const missing = all<{ name: string; year: number | null }>("SELECT name, year FROM import_titles WHERE job_id = ? AND state = 'missing' ORDER BY name LIMIT 500", id);
  return { job, plan, titles: { matched: counts.matched ?? 0, found: counts.found ?? 0, missing: counts.missing ?? 0, pending: counts.pending ?? 0 }, missing };
}

/** Pick the TMDB hit for an export title: same title (or original title) and year, else the only same-year film. */
async function lookup(t: TitleRef): Promise<number | null> {
  if (t.imdb) {
    const hit = await findByImdb(t.imdb);
    if (!hit) return null;
    upsertTitle(await fetchTitle(hit.kind, hit.tmdb_id));
    return one<{ id: number }>("SELECT id FROM films WHERE tmdb_id = ? AND kind = ?", hit.tmdb_id, hit.kind)?.id ?? null;
  }
  const hits = (await searchTmdb(t.name)).filter((h) => t.year === null || (h.year !== null && Math.abs(h.year - t.year) <= 1));
  const name = fold(t.name);
  const exact = (h: (typeof hits)[number]) => fold(h.title) === name || (h.original_title && fold(h.original_title) === name);
  const best = hits.find((h) => exact(h) && h.year === t.year && h.kind === "film") ?? hits.find((h) => exact(h) && h.year === t.year) ?? hits.find((h) => exact(h)) ??
    (hits.filter((h) => h.year === t.year).length === 1 ? hits.find((h) => h.year === t.year) : undefined);
  if (!best) return null;
  upsertTitle(await fetchTitle(best.kind, best.tmdb_id));
  return one<{ id: number }>("SELECT id FROM films WHERE tmdb_id = ? AND kind = ?", best.tmdb_id, best.kind)?.id ?? null;
}

/** Look up the next few unmatched titles on TMDB (adding them to the catalogue). Call repeatedly until `left` is 0. */
export async function resolveBatch(id: number, userId: number, size = 12): Promise<{ done: number; left: number; error?: string }> {
  const job = importJob(id, userId);
  if (!job || job.status !== "review") return { done: 0, left: 0 };
  if (!tmdbConfigured()) {
    run("UPDATE import_titles SET state = 'missing' WHERE job_id = ? AND state = 'pending'", id);
    return { done: 0, left: 0 };
  }
  const batch = all<TitleRef & { year: number | null }>("SELECT key, name, year, imdb FROM import_titles WHERE job_id = ? AND state = 'pending' LIMIT ?", id, size);
  let done = 0;
  const results = await Promise.allSettled(batch.map(async (t) => [t.key, await lookup({ ...t, imdb: t.imdb ?? undefined })] as const));
  for (const [i, r] of results.entries()) {
    const key = batch[i].key;
    if (r.status === "rejected") {
      // A TMDB outage shouldn't lose the title: leave it pending unless it keeps failing.
      if (/TMDB (4\d\d)/.test(String(r.reason))) run("UPDATE import_titles SET state = 'missing' WHERE job_id = ? AND key = ?", id, key);
      else return { done, left: batch.length - done, error: "TMDB isn't answering right now. Try again in a minute." };
      continue;
    }
    run("UPDATE import_titles SET film_id = ?, state = ? WHERE job_id = ? AND key = ?", r.value[1], r.value[1] ? "found" : "missing", id, key);
    done++;
  }
  const left = one<{ n: number }>("SELECT COUNT(*) n FROM import_titles WHERE job_id = ? AND state = 'pending'", id)!.n;
  return { done, left };
}

export type ImportResult = { logs: number; reviews: number; watchlist: number; skipped: number; unmatched: number };

/** Write the matched entries. Re-importing the same export adds nothing twice. */
export function applyImport(id: number, user: { id: number; created_at: string; email_verified_at: string | null; display_name: string }): ImportResult | null {
  const job = importJob(id, user.id);
  if (!job || job.status !== "review") return null;
  const plan = JSON.parse(one<{ plan: string }>("SELECT plan FROM import_jobs WHERE id = ?", id)!.plan) as Plan;
  const filmFor = new Map(all<{ key: string; film_id: number | null }>("SELECT key, film_id FROM import_titles WHERE job_id = ?", id).map((r) => [r.key, r.film_id]));
  const linksOk = !isNewAccount(user.created_at, user.email_verified_at);
  const result: ImportResult = { logs: 0, reviews: 0, watchlist: 0, skipped: 0, unmatched: 0 };
  tx(() => {
    for (const l of plan.logs) {
      const filmId = filmFor.get(l.key);
      if (!filmId) { result.unmatched++; continue; }
      const at = `${l.date} 12:00:00`;
      const exists = one("SELECT 1 x FROM logs WHERE user_id = ? AND film_id = ? AND watched_on = ?", user.id, filmId, l.date);
      if (exists) result.skipped++;
      else {
        run(
          "INSERT INTO logs (user_id, film_id, watched_on, rating, liked, rewatch, source, created_at) VALUES (?,?,?,?,?,?,?,?)",
          user.id, filmId, l.date, l.rating, l.liked ? 1 : 0, l.rewatch ? 1 : 0, plan.source, at,
        );
        result.logs++;
      }
      if (l.review) {
        const body = (linksOk ? l.review : stripLinks(l.review)).slice(0, 8000);
        if (!one("SELECT 1 x FROM reviews WHERE user_id = ? AND film_id = ? AND body = ?", user.id, filmId, body)) {
          run("INSERT INTO reviews (user_id, film_id, rating, body, source, created_at) VALUES (?,?,?,?,?,?)", user.id, filmId, l.rating, body, plan.source, at);
          result.reviews++;
        }
      }
    }
    for (const w of plan.watchlist) {
      const filmId = filmFor.get(w.key);
      if (!filmId) { result.unmatched++; continue; }
      if (run("INSERT OR IGNORE INTO watchlist (user_id, film_id, added_at) VALUES (?,?,?)", user.id, filmId, `${w.date} 12:00:00`).changes) result.watchlist++;
      else result.skipped++;
    }
    run("UPDATE import_jobs SET status = 'done', done_at = datetime('now'), result = ? WHERE id = ?", JSON.stringify(result), id);
    // The plan (with review text) isn't needed any more.
    run("UPDATE import_jobs SET plan = '{}' WHERE id = ?", id);
    run("DELETE FROM import_titles WHERE job_id = ?", id);
  });
  notify(user.id, "import", "📥", "Import finished", `Diary: ${result.logs} · Reviews: ${result.reviews} · Watchlist: ${result.watchlist}`, `/u/${encodeURIComponent(one<{ u: string }>("SELECT username u FROM users WHERE id = ?", user.id)!.u)}/diary`);
  return result;
}

export function recentImports(userId: number) {
  return all<ImportJob>("SELECT id, user_id, source, status, created_at, done_at, result FROM import_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 5", userId);
}

/** Unfinished imports hold a copy of the export; drop them after a week. */
export function pruneImports(): number {
  return Number(run("DELETE FROM import_jobs WHERE status = 'review' AND created_at < datetime('now', '-7 days')").changes);
}
