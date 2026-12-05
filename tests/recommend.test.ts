import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, blend, contentSimilarity, cooccurrence, type Meta } from "../src/lib/recommend-core.ts";

const m = (id: number, director: string, genres: string, country = "MY", year = 2020, kind = "film"): Meta => ({ id, director, genres, country, year, kind });

test("cooccurrence normalises popularity", () => {
  assert.equal(cooccurrence(0, 10, 10), 0);
  assert.ok(cooccurrence(5, 10, 10) > cooccurrence(5, 10, 1000), "a niche co-favourite beats a blockbuster everyone logged");
  assert.equal(cooccurrence(3, 0, 5), 0);
});

test("content similarity: director > genres > country", () => {
  const seed = m(1, "Joko Anwar", "Horror,Thriller", "ID");
  const sameDir = contentSimilarity(seed, m(2, "Joko Anwar", "Drama", "ID"));
  const sameGenre = contentSimilarity(seed, m(3, "Someone Else", "Horror,Thriller", "ID"));
  const unrelated = contentSimilarity(seed, m(4, "Other", "Comedy", "US", 1980, "series"));
  assert.ok(sameDir.score > sameGenre.score && sameGenre.score > unrelated.score);
  assert.deepEqual(sameDir.reason, { kind: "director", detail: "Joko Anwar" });
  assert.deepEqual(sameGenre.reason, { kind: "genre", detail: "Horror" });
  assert.equal(unrelated.reason, null);
  assert.ok(contentSimilarity(m(1, "A & B", "Drama"), m(2, "B", "Comedy")).reason?.kind === "director", "co-directors count");
  assert.equal(contentSimilarity(m(1, "Unknown", "Drama"), m(2, "Unknown", "Drama")).reason?.kind, "genre", "'Unknown' isn't a shared director");
});

test("blend: few ratings → content leads; many → fans lead", () => {
  const seed = m(1, "Joko Anwar", "Horror");
  const cands = [m(2, "Joko Anwar", "Horror"), m(3, "Someone", "Comedy", "KR")];
  const fans = new Map([[3, 0.9]]);
  assert.equal(blend(seed, fans, cands, 0)[0].id, 2, "no rating data: same director first");
  const many = blend(seed, fans, cands, 200);
  assert.equal(many[0].id, 3, "strong fan signal wins with enough support");
  assert.deepEqual(many[0].reason, { kind: "fans" });
  assert.ok(!blend(seed, fans, [seed, ...cands], 5).some((x) => x.id === 1), "never recommends itself");
});

test("aggregate: sums seeds, excludes seen, explains with the strongest seed", () => {
  const n = new Map([
    [10, [{ id: 1, score: 0.5, reason: { kind: "fans" as const } }, { id: 2, score: 0.4, reason: { kind: "fans" as const } }]],
    [20, [{ id: 1, score: 0.3, reason: { kind: "fans" as const } }, { id: 3, score: 0.9, reason: { kind: "fans" as const } }, { id: 99, score: 1, reason: { kind: "fans" as const } }]],
  ]);
  const r = aggregate([{ id: 10, weight: 1, title: "Ten" }, { id: 20, weight: 1, title: "Twenty" }], n, new Set([99]));
  assert.deepEqual(r.map((x) => x.id), [3, 1, 2]);
  assert.equal(r.find((x) => x.id === 1)!.because, "Ten", "0.5 from Ten beats 0.3 from Twenty");
  assert.ok(!r.some((x) => x.id === 99), "already seen");
});

import { containsLink, fingerprint, isNewAccount } from "../src/lib/antispam-core.ts";

test("anti-spam: links, new accounts, duplicates", () => {
  for (const t of ["see https://x.co", "www.spam.example", "visit cheapfollowers.shop now", "kisah.my/film"]) assert.equal(containsLink(t), true, t);
  for (const t of ["Loved it. 10/10", "Dr. Strange", "the end... or is it", "Rating: 4.5/5"]) assert.equal(containsLink(t), false, t);
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.equal(isNewAccount("2026-12-05 08:00:00", null, now), true);
  assert.equal(isNewAccount("2026-12-04 08:00:00", null, now), false, "older than a day");
  assert.equal(isNewAccount("2026-12-05 08:00:00", "2026-12-05 09:00:00", now), false, "confirmed email lifts it");
  assert.equal(fingerprint("Buy  CHEAP followers!!!"), fingerprint("buy cheap followers"));
});

import { parsePrefs, unsubscribeSig, verifyUnsubscribe, digestDue, DEFAULT_PREFS } from "../src/lib/email-prefs-core.ts";

test("email prefs: defaults, parsing, signed unsubscribe, digest cadence", () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.equal(DEFAULT_PREFS.news, false, "marketing needs opt-in");
  assert.deepEqual(parsePrefs('{"digest":false,"junk":1}'), { reminders: true, digest: false, news: false });
  assert.deepEqual(parsePrefs("not json"), DEFAULT_PREFS);
  const sig = unsubscribeSig("s", 7, "digest");
  assert.equal(verifyUnsubscribe("s", 7, "digest", sig), true);
  assert.equal(verifyUnsubscribe("s", 8, "digest", sig), false, "another member");
  assert.equal(verifyUnsubscribe("s", 7, "reminders", sig), false, "another kind");
  assert.equal(verifyUnsubscribe("s", 7, "digest", "short"), false);
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.equal(digestDue(null, now, 3), true);
  assert.equal(digestDue(null, now, 0), false, "nothing to say, no email");
  assert.equal(digestDue("2026-12-01 12:00:00", now, 3), false, "sent 4 days ago");
  assert.equal(digestDue("2026-11-28 12:00:00", now, 3), true);
});
