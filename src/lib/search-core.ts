/** Film search: SQLite FTS5 ranking + trigram substrings + fuzzy "did you mean". Pure, so it's unit-tested with an in-memory DB. */

export const SEARCH_SCHEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS films_fts USING fts5(
  title, original_title, director, cast_names,
  content='films', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
-- Substrings, for scripts without spaces (Thai, Chinese, Japanese, Korean) and mid-word matches.
CREATE VIRTUAL TABLE IF NOT EXISTS films_tri USING fts5(
  title, original_title,
  content='films', content_rowid='id', tokenize='trigram remove_diacritics 1'
);
CREATE TRIGGER IF NOT EXISTS films_search_ai AFTER INSERT ON films BEGIN
  INSERT INTO films_fts(rowid, title, original_title, director, cast_names) VALUES (new.id, new.title, new.original_title, new.director, new.cast_names);
  INSERT INTO films_tri(rowid, title, original_title) VALUES (new.id, new.title, new.original_title);
END;
CREATE TRIGGER IF NOT EXISTS films_search_ad AFTER DELETE ON films BEGIN
  INSERT INTO films_fts(films_fts, rowid, title, original_title, director, cast_names) VALUES ('delete', old.id, old.title, old.original_title, old.director, old.cast_names);
  INSERT INTO films_tri(films_tri, rowid, title, original_title) VALUES ('delete', old.id, old.title, old.original_title);
END;
CREATE TRIGGER IF NOT EXISTS films_search_au AFTER UPDATE OF title, original_title, director, cast_names ON films BEGIN
  INSERT INTO films_fts(films_fts, rowid, title, original_title, director, cast_names) VALUES ('delete', old.id, old.title, old.original_title, old.director, old.cast_names);
  INSERT INTO films_tri(films_tri, rowid, title, original_title) VALUES ('delete', old.id, old.title, old.original_title);
  INSERT INTO films_fts(rowid, title, original_title, director, cast_names) VALUES (new.id, new.title, new.original_title, new.director, new.cast_names);
  INSERT INTO films_tri(rowid, title, original_title) VALUES (new.id, new.title, new.original_title);
END;
`;

/** Rebuild both indexes from the films table (on boot; cheap for tens of thousands of titles). */
export const REBUILD_SEARCH = "INSERT INTO films_fts(films_fts) VALUES('rebuild'); INSERT INTO films_tri(films_tri) VALUES('rebuild');";

/** Lowercase, strip accents and punctuation: "Amélie!" → "amelie". */
export function fold(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
}

/** User text → a safe FTS5 query: every word must match, the last one as a prefix ("pengab" → "pengab"*). */
export function ftsQuery(q: string): string | null {
  const words = fold(q).split(" ").filter(Boolean).slice(0, 8);
  if (!words.length) return null;
  return words.map((w, i) => `"${w.replace(/"/g, "")}"${i === words.length - 1 || w.length >= 3 ? "*" : ""}`).join(" ");
}

/** Phrase query for the trigram index (needs 3+ characters). */
export function trigramQuery(q: string): string | null {
  const t = q.trim().replace(/"/g, "");
  return [...t].length >= 3 ? `"${t}"` : null;
}

type Db = { prepare(sql: string): { all(...p: unknown[]): unknown[] } };

/** Matching film ids, best first: word matches ranked by BM25 (title counts most), then substring-only matches. */
export function searchFilmIds(db: Db, q: string, limit = 200): number[] {
  const ids: number[] = [];
  const m = ftsQuery(q);
  if (m) {
    for (const r of db.prepare("SELECT rowid id FROM films_fts WHERE films_fts MATCH ? ORDER BY bm25(films_fts, 10.0, 8.0, 3.0, 2.0) LIMIT ?").all(m, limit) as { id: number }[]) ids.push(r.id);
  }
  const tq = trigramQuery(q);
  if (tq && ids.length < limit) {
    const seen = new Set(ids);
    for (const r of db.prepare("SELECT rowid id FROM films_tri WHERE films_tri MATCH ? ORDER BY rank LIMIT ?").all(tq, limit) as { id: number }[]) if (!seen.has(r.id)) ids.push(r.id);
  }
  return ids;
}

/** Trigram set of a folded string, padded so short words still count. */
function grams(s: string): Set<string> {
  const t = ` ${fold(s)} `;
  const out = new Set<string>();
  const chars = [...t];
  for (let i = 0; i + 3 <= chars.length; i++) out.add(chars.slice(i, i + 3).join(""));
  return out;
}

/** 0..1 similarity (Dice coefficient over trigrams): survives typos and missing letters. */
export function similarity(a: string, b: string): number {
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const g of A) if (B.has(g)) both++;
  return (2 * both) / (A.size + B.size);
}

/** "Did you mean …?" for a query with no results. Compares against every title and original title. */
export function suggest<T extends { title: string; original_title?: string | null }>(q: string, films: T[], max = 4, threshold = 0.42): T[] {
  if ([...q.trim()].length < 3) return [];
  return films
    .map((f) => ({ f, s: Math.max(similarity(q, f.title), f.original_title ? similarity(q, f.original_title) : 0) }))
    .filter((x) => x.s >= threshold)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.f);
}
