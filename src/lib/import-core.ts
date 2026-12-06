import { inflateRawSync } from "node:zlib";
import { fold } from "./search-core.ts";

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, CRLF or LF. A leading BOM is ignored. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** CSV rows → objects keyed by the header row. */
export function csvObjects(text: string): Record<string, string>[] {
  const [head, ...rest] = parseCsv(text);
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/** Minimal ZIP reader (stored and deflated entries) via the central directory. Enough for export archives. */
export function unzip(buf: Buffer, maxTotal = 100 * 1024 * 1024): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a ZIP file.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Damaged ZIP file.");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    total += usize;
    if (total > maxTotal) throw new Error("The archive is too large.");
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("Damaged ZIP file.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, inflateRawSync(data, { maxOutputLength: Math.max(usize, 1) }));
  }
  return out;
}

export type Source = "letterboxd" | "imdb";
/** One title as it appears in the export. */
export type TitleRef = { key: string; name: string; year: number | null; imdb?: string };
export type PlanLog = { key: string; date: string; rating: number | null; rewatch: boolean; liked: boolean; review?: string; dated: boolean };
export type Plan = { source: Source; titles: TitleRef[]; logs: PlanLog[]; watchlist: { key: string; date: string }[]; counts: Record<string, number> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = (s: string | undefined, fallback: string) => (s && DATE.test(s.slice(0, 10)) ? s.slice(0, 10) : fallback);
const starRating = (s: string | undefined): number | null => {
  const n = Number(s);
  return s && Number.isFinite(n) && n >= 0.5 && n <= 5 ? Math.round(n * 2) / 2 : null;
};

export const titleKey = (name: string, year: number | null) => `${fold(name)}|${year ?? ""}`;

/** Letterboxd review text is light HTML. Keep line breaks, drop tags, decode the common entities. */
export function reviewText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Which Letterboxd file is this? By name inside the archive, else by its columns. */
export function letterboxdKind(name: string, header: string[]): "diary" | "reviews" | "ratings" | "watched" | "watchlist" | "likes" | null {
  const base = name.toLowerCase().replace(/\\/g, "/");
  if (/(^|\/)deleted\//.test(base) || /(^|\/)lists\//.test(base) || /(^|\/)orphaned\//.test(base)) return null;
  if (/(^|\/)likes\/films\.csv$/.test(base)) return "likes";
  for (const k of ["diary", "reviews", "ratings", "watched", "watchlist"] as const) if (base.endsWith(`${k}.csv`)) return k;
  const h = new Set(header);
  if (!h.has("Name") || !h.has("Year")) return null;
  if (h.has("Review")) return "reviews";
  if (h.has("Watched Date")) return "diary";
  if (h.has("Rating")) return "ratings";
  return null; // a bare Name/Year file is ambiguous (watched or watchlist): needs its file name
}

/**
 * Turn export files into a plan: the titles to find, diary entries to create and watchlist rows.
 * Letterboxd: dated diary entries (with their reviews) come first; ratings, likes and "watched"
 * add one undated entry for titles that have no diary entry. IMDb: one entry per rating.
 */
export function buildPlan(files: Map<string, string>, today: string): Plan {
  const titles = new Map<string, TitleRef>();
  const ref = (name: string, year: string, imdb?: string) => {
    const y = /^\d{4}$/.test(year) ? Number(year) : null;
    const key = imdb ? `imdb:${imdb}` : titleKey(name, y);
    if (!titles.has(key)) titles.set(key, { key, name, year: y, ...(imdb ? { imdb } : {}) });
    return key;
  };
  const logs: PlanLog[] = [];
  const watchlist: { key: string; date: string }[] = [];
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);

  // IMDb ratings export
  for (const [name, text] of files) {
    const rows = csvObjects(text);
    if (!rows.length || !("Const" in rows[0]) || !("Your Rating" in rows[0])) continue;
    for (const r of rows) {
      if (!/^tt\d+$/.test(r.Const) || !r.Title) continue;
      const ten = Number(r["Your Rating"]);
      const key = ref(r.Title, r.Year, r.Const);
      logs.push({ key, date: day(r["Date Rated"], today), rating: ten >= 1 && ten <= 10 ? Math.max(0.5, Math.round(ten) / 2) : null, rewatch: false, liked: false, dated: false });
      bump("ratings");
    }
    files.delete(name);
    return { source: "imdb", titles: [...titles.values()], logs, watchlist, counts };
  }

  const byKind: Record<string, Record<string, string>[]> = {};
  for (const [name, text] of files) {
    const rows = csvObjects(text);
    const kind = letterboxdKind(name, rows.length ? Object.keys(rows[0]) : parseCsv(text)[0] ?? []);
    if (kind) (byKind[kind] ??= []).push(...rows.filter((r) => r.Name));
  }

  // Reviews attach to the diary entry with the same title and watched date.
  const reviewFor = new Map<string, { text: string; rating: number | null; rewatch: boolean }>();
  for (const r of byKind.reviews ?? []) {
    const key = ref(r.Name, r.Year);
    const text = reviewText(r.Review ?? "");
    if (!text) continue;
    reviewFor.set(`${key}@${day(r["Watched Date"] || r.Date, today)}`, { text, rating: starRating(r.Rating), rewatch: r.Rewatch === "Yes" });
    bump("reviews");
  }
  const liked = new Set((byKind.likes ?? []).map((r) => ref(r.Name, r.Year)));
  const hasEntry = new Set<string>();
  for (const r of byKind.diary ?? []) {
    const key = ref(r.Name, r.Year);
    const date = day(r["Watched Date"] || r.Date, today);
    const rv = reviewFor.get(`${key}@${date}`);
    reviewFor.delete(`${key}@${date}`);
    logs.push({ key, date, rating: starRating(r.Rating) ?? rv?.rating ?? null, rewatch: r.Rewatch === "Yes", liked: liked.has(key), review: rv?.text, dated: true });
    hasEntry.add(key);
    bump("diary");
  }
  // Reviews written without a diary entry still become an entry on their date.
  for (const [k, rv] of reviewFor) {
    const at = k.lastIndexOf("@");
    const key = k.slice(0, at);
    logs.push({ key, date: k.slice(at + 1), rating: rv.rating, rewatch: rv.rewatch, liked: liked.has(key), review: rv.text, dated: true });
    hasEntry.add(key);
  }
  const ratings = new Map((byKind.ratings ?? []).map((r) => [ref(r.Name, r.Year), r] as const));
  bump("ratings", ratings.size);
  const undated = new Map<string, string>(); // key → date it was marked
  for (const r of [...(byKind.watched ?? []), ...(byKind.ratings ?? []), ...(byKind.likes ?? [])]) {
    const key = ref(r.Name, r.Year);
    if (!hasEntry.has(key) && !undated.has(key)) undated.set(key, day(r.Date, today));
  }
  bump("watched", (byKind.watched ?? []).length);
  bump("likes", liked.size);
  for (const [key, date] of undated) {
    logs.push({ key, date, rating: starRating(ratings.get(key)?.Rating), rewatch: false, liked: liked.has(key), dated: false });
  }
  for (const r of byKind.watchlist ?? []) watchlist.push({ key: ref(r.Name, r.Year), date: day(r.Date, today) });
  bump("watchlist", watchlist.length);
  return { source: "letterboxd", titles: [...titles.values()], logs, watchlist, counts };
}

/** Catalogue lookup for export titles: exact folded title (or original title) and year, then ±1 year. */
export function matcher(films: { id: number; title: string; original_title: string | null; year: number; imdb_id: string | null }[]) {
  const byTitle = new Map<string, { id: number; year: number }[]>();
  const byImdb = new Map<string, number>();
  for (const f of films) {
    for (const t of new Set([fold(f.title), f.original_title ? fold(f.original_title) : ""])) {
      if (!t) continue;
      const list = byTitle.get(t) ?? [];
      list.push({ id: f.id, year: f.year });
      byTitle.set(t, list);
    }
    if (f.imdb_id) byImdb.set(f.imdb_id, f.id);
  }
  return (t: TitleRef): number | null => {
    if (t.imdb && byImdb.has(t.imdb)) return byImdb.get(t.imdb)!;
    const cands = byTitle.get(fold(t.name)) ?? [];
    if (t.year === null) return cands.length === 1 ? cands[0].id : null;
    return cands.find((c) => c.year === t.year)?.id ?? (cands.filter((c) => Math.abs(c.year - t.year!) === 1).length === 1 ? cands.find((c) => Math.abs(c.year - t.year!) === 1)!.id : null);
  };
}

/** For accounts not yet allowed to post links: imported text keeps its words, not its URLs. */
export const stripLinks = (s: string) => s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link removed]");

/** Letterboxd's own import format (https://letterboxd.com/about/importing-data/). */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
