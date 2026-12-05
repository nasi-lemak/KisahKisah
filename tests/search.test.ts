import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fold, ftsQuery, trigramQuery, searchFilmIds, similarity, suggest, SEARCH_SCHEMA, REBUILD_SEARCH } from "../src/lib/search-core.ts";

const FILMS: [string, string | null, string, string][] = [
  ["Amélie", "Le Fabuleux Destin d'Amélie Poulain", "Jean-Pierre Jeunet", "Audrey Tautou"],
  ["Parasite", "기생충", "Bong Joon-ho", "Song Kang-ho, Choi Woo-shik"],
  ["Satan's Slaves", "Pengabdi Setan", "Joko Anwar", "Tara Basro"],
  ["How to Make Millions Before Grandma Dies", "หลานม่า", "Pat Boonnitipat", "Putthipong Assaratanakul"],
  ["Ola Bola", null, "Chiu Keng Guan", "JC Chee"],
  ["The Wailing", "곡성", "Na Hong-jin", "Kwak Do-won"],
];

function db() {
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE films (id INTEGER PRIMARY KEY, title TEXT, original_title TEXT, director TEXT, cast_names TEXT NOT NULL DEFAULT '')");
  const ins = d.prepare("INSERT INTO films (title, original_title, director, cast_names) VALUES (?,?,?,?)");
  ins.run(...FILMS[0]); // inserted before the index exists: covered by the rebuild
  d.exec(SEARCH_SCHEMA);
  d.exec(REBUILD_SEARCH);
  for (const f of FILMS.slice(1)) ins.run(...f); // covered by the triggers
  return d;
}
const titles = (d: DatabaseSync, q: string) => searchFilmIds(d, q).map((id) => FILMS[id - 1][0]);

test("search: accents, scripts, prefixes, people", () => {
  const d = db();
  assert.deepEqual(titles(d, "amelie"), ["Amélie"], "accent-insensitive");
  assert.deepEqual(titles(d, "기생충"), ["Parasite"], "Korean original title");
  assert.deepEqual(titles(d, "pengab"), ["Satan's Slaves"], "prefix of original title");
  assert.deepEqual(titles(d, "หลาน"), ["How to Make Millions Before Grandma Dies"], "Thai");
  assert.deepEqual(titles(d, "ม่า"), ["How to Make Millions Before Grandma Dies"], "Thai substring (no spaces between words)");
  assert.deepEqual(titles(d, "joko anwar"), ["Satan's Slaves"], "director");
  assert.deepEqual(titles(d, "song kang"), ["Parasite"], "cast");
  assert.deepEqual(titles(d, "rasit"), ["Parasite"], "mid-word substring");
  assert.deepEqual(titles(d, 'wailing" OR *'), [], "FTS syntax in input is neutralised");
});

test("search: index follows edits and deletes", () => {
  const d = db();
  d.prepare("UPDATE films SET title = 'Ola Bola (2016)', cast_names = 'Bront Palarae' WHERE title = 'Ola Bola'").run();
  assert.deepEqual(titles(d, "bront"), ["Ola Bola"]);
  d.prepare("DELETE FROM films WHERE title = 'Amélie'").run();
  assert.deepEqual(titles(d, "amelie"), []);
});

test("search: ranking puts title matches first", () => {
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE films (id INTEGER PRIMARY KEY, title TEXT, original_title TEXT, director TEXT, cast_names TEXT NOT NULL DEFAULT '')");
  d.exec(SEARCH_SCHEMA);
  d.prepare("INSERT INTO films (title, director, cast_names) VALUES (?,?,?)").run("A Quiet Day", "Someone", "Bola Tinubu");
  d.prepare("INSERT INTO films (title, director, cast_names) VALUES (?,?,?)").run("Bola", "Other", "");
  assert.deepEqual(searchFilmIds(d, "bola"), [2, 1]);
});

test("search: helpers and did-you-mean", () => {
  assert.equal(fold("  Amélie!  "), "amelie");
  assert.equal(ftsQuery("Pengabdi Set"), '"pengabdi"* "set"*');
  assert.equal(ftsQuery("!!"), null);
  assert.equal(trigramQuery("ab"), null);
  assert.ok(similarity("parasyte", "Parasite") > 0.5);
  assert.ok(similarity("ola bola", "Exhuma") < 0.2);
  const films = FILMS.map(([title, original_title]) => ({ title, original_title }));
  assert.equal(suggest("parasyte", films)[0].title, "Parasite", "typo");
  assert.equal(suggest("amilie", films)[0].title, "Amélie", "typo + accent");
  assert.equal(suggest("the wailling", films)[0].title, "The Wailing");
  assert.deepEqual(suggest("zz", films), [], "too short to guess");
});

import { absolute, snippet, titleSchema } from "../src/lib/seo-core.ts";

test("seo: snippets, urls, structured data", () => {
  assert.equal(absolute("https://kisah.example/", "/film/x"), "https://kisah.example/film/x");
  assert.equal(snippet("Short."), "Short.");
  const long = "A twelve-year-old's body begins to change in ways her rural school cannot contain, and the forest has noticed, and so have the teachers, and the town.";
  const s = snippet(long, 80);
  assert.ok(s.length <= 80 && s.endsWith("…") && !s.includes("  "), s);
  const m = titleSchema({ kind: "film", title: "Tiger Stripes", original_title: null, year: 2023, director: "Amanda Nell Eu", genres: "Horror,Drama", country: "MY", synopsis: "x", runtime: 95, avg_rating: 4.25, rated: 12, url: "https://k/film/t" });
  assert.equal(m["@type"], "Movie");
  assert.equal(m.duration, "PT95M");
  assert.deepEqual(m.aggregateRating, { "@type": "AggregateRating", ratingValue: 4.3, bestRating: 5, worstRating: 0.5, ratingCount: 12 });
  const tv = titleSchema({ kind: "series", title: "Squid Game", original_title: "오징어 게임", year: 2021, director: "Hwang Dong-hyuk", genres: "Drama", country: "KR", synopsis: "y", url: "u" });
  assert.equal(tv["@type"], "TVSeries");
  assert.equal(tv.alternateName, "오징어 게임");
  assert.ok(!("aggregateRating" in tv), "no ratings, no aggregate");
});

import { FILM_STATS_SCHEMA, REBUILD_FILM_STATS } from "../src/lib/stats-schema.ts";

test("film stats: rebuild + triggers match a full recount", () => {
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE logs (id INTEGER PRIMARY KEY, film_id INTEGER, rating REAL); CREATE TABLE reviews (id INTEGER PRIMARY KEY, film_id INTEGER)");
  const log = d.prepare("INSERT INTO logs (film_id, rating) VALUES (?, ?)");
  log.run(1, 4); log.run(1, null); log.run(2, 3);
  d.prepare("INSERT INTO reviews (film_id) VALUES (?)").run(1);
  d.exec(FILM_STATS_SCHEMA);
  d.exec(REBUILD_FILM_STATS);
  log.run(1, 5); log.run(3, 2);                     // insert
  d.prepare("UPDATE logs SET rating = 1 WHERE film_id = 2").run();   // re-rate
  d.prepare("UPDATE logs SET film_id = 3 WHERE rating IS NULL").run(); // moved to another title
  d.prepare("DELETE FROM logs WHERE rating = 5").run();              // delete
  d.prepare("INSERT INTO reviews (film_id) VALUES (?)").run(3);
  const stats = d.prepare("SELECT film_id, log_count, rating_sum, rating_n, review_count FROM film_stats WHERE log_count > 0 OR review_count > 0 ORDER BY film_id").all();
  const truth = d.prepare(`SELECT f.film_id, COUNT(l.id) log_count, COALESCE(SUM(l.rating), 0) rating_sum, COUNT(l.rating) rating_n,
    (SELECT COUNT(*) FROM reviews r WHERE r.film_id = f.film_id) review_count
    FROM (SELECT film_id FROM logs UNION SELECT film_id FROM reviews) f LEFT JOIN logs l ON l.film_id = f.film_id GROUP BY f.film_id ORDER BY f.film_id`).all();
  assert.deepEqual(stats, truth);
});
