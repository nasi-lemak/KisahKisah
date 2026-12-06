import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPlan, matcher, parseCsv, reviewText, stripLinks, titleKey, toCsv, unzip } from "../src/lib/import-core.ts";

const FIX = new URL("./fixtures/letterboxd/", import.meta.url);
const zipFiles = () => new Map([...unzip(readFileSync(new URL("export.zip", FIX)))].map(([k, v]) => [k, v.toString("utf8")]));

test("CSV: quotes, doubled quotes, newlines in fields, CRLF, BOM", () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n'), [["a", "b"], ["x, y", 'say "hi"\nthere']]);
  assert.deepEqual(parseCsv("a,b\n1,\n"), [["a", "b"], ["1", ""]]);
  assert.deepEqual(parseCsv(toCsv([["T, x", 'q"', null, 3]])), [["T, x", 'q"', "", "3"]]);
});

test("ZIP: reads a real Letterboxd-shaped export", () => {
  const files = zipFiles();
  assert.ok(files.has("diary.csv") && files.has("likes/films.csv") && files.has("profile.csv"));
  assert.throws(() => unzip(Buffer.from("not a zip at all, sorry")), /Not a ZIP/);
});

test("Letterboxd plan: diary with reviews, undated watched/ratings/likes, watchlist", () => {
  const plan = buildPlan(zipFiles(), "2026-01-01");
  assert.equal(plan.source, "letterboxd");
  const by = (name: string) => plan.logs.filter((l) => l.key.startsWith(titleKey(name, null)));
  const pengabdi = by("Pengabdi Setan");
  assert.equal(pengabdi.length, 1);
  assert.deepEqual({ ...pengabdi[0], review: undefined }, { key: "pengabdi setan|2017", date: "2024-05-09", rating: 5, rewatch: true, liked: false, review: undefined, dated: true });
  assert.equal(pengabdi[0].review, 'The bell.\n\nTHE BELL. Joko Anwar & co, "masters".');
  // Ola Bola has a diary entry, so its rating/watched rows add nothing more.
  assert.equal(by("Ola Bola").length, 1);
  // Parasite: undated (watched + rating + like) → one entry with the rating and the like.
  assert.deepEqual(by("Parasite"), [{ key: "parasite|2019", date: "2023-01-15", rating: 5, rewatch: false, liked: true, dated: false }]);
  // A review with no diary entry still becomes an entry.
  assert.equal(by("Some Unknown Film")[0].review, "Fine, I guess. https://spam.example/x");
  assert.equal(plan.watchlist.length, 2);
  assert.deepEqual(plan.counts, { reviews: 2, diary: 3, ratings: 2, watched: 3, likes: 1, watchlist: 2 });
  assert.equal(new Set(plan.titles.map((t) => t.key)).size, plan.titles.length);
});

test("IMDb plan: ratings out of 10 become half stars, matched by IMDb id", () => {
  const plan = buildPlan(new Map([["ratings.csv", readFileSync(new URL("imdb-ratings.csv", FIX), "utf8")]]), "2026-01-01");
  assert.equal(plan.source, "imdb");
  assert.deepEqual(plan.logs.map((l) => [l.key, l.rating, l.date]), [["imdb:tt6751668", 5, "2023-02-01"], ["imdb:tt0000001", 3.5, "2023-02-02"]]);
  const find = matcher([{ id: 9, title: "Parasite", original_title: "기생충", year: 2019, imdb_id: "tt6751668" }]);
  assert.equal(find(plan.titles[0]), 9);
  assert.equal(find(plan.titles[1]), null);
});

test("matcher: folded titles, original titles, ±1 year only when unambiguous", () => {
  const find = matcher([
    { id: 1, title: "Pengabdi Setan", original_title: null, year: 2017, imdb_id: null },
    { id: 2, title: "Pengabdi Setan", original_title: null, year: 1980, imdb_id: null },
    { id: 3, title: "Hảo Hán", original_title: "Hao Han Original", year: 2020, imdb_id: null },
  ]);
  assert.equal(find({ key: "", name: "pengabdi setan", year: 2017 }), 1);
  assert.equal(find({ key: "", name: "Pengabdi Setan", year: 1981 }), 2, "off by one year");
  assert.equal(find({ key: "", name: "Pengabdi Setan", year: null }), null, "two candidates, no year: don't guess");
  assert.equal(find({ key: "", name: "Hao Han", year: 2021 }), 3, "accents folded");
  assert.equal(find({ key: "", name: "Hao Han Original", year: 2020 }), 3, "original title");
  assert.equal(find({ key: "", name: "Something Else", year: 2020 }), null);
});

test("review text and link stripping", () => {
  assert.equal(reviewText("<p>One</p><p>Two &#8217;s &#x2014; ok</p>"), "One\n\nTwo ’s — ok");
  assert.equal(stripLinks("see https://x.example/a and www.y.example ok"), "see [link removed] and [link removed] ok");
});

import { mentionsIn, splitMentions } from "../src/lib/mention-core.ts";

test("mentions: usernames, not emails or URLs, deduplicated", () => {
  assert.deepEqual(mentionsIn("@Budi and @aisyah, also @budi again. mail me@example.com or see x.com/@nope"), ["budi", "aisyah"]);
  assert.deepEqual(mentionsIn("@ab too short, (@nong_23) ok, @waytoolongusername_over20 no"), ["nong_23"]);
  assert.deepEqual(splitMentions("hi @Budi!"), ["hi ", { username: "budi", raw: "@Budi" }, "!"]);
  assert.deepEqual(splitMentions("@aisyah"), [{ username: "aisyah", raw: "@aisyah" }]);
  assert.deepEqual(splitMentions("no mentions"), ["no mentions"]);
});
