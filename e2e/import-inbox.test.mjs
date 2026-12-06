// Letterboxd / IMDb import (with TMDB look-up), Letterboxd CSV export, the notifications inbox and @mentions.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { ROOT, openBrowser, startServer, startTmdbMock } from "./harness.mjs";

const ZIP = { name: "letterboxd-export.zip", mimeType: "application/zip", buffer: readFileSync(path.join(ROOT, "tests", "fixtures", "letterboxd", "export.zip")) };
// A second file in the same upload: a rating for a title only TMDB knows.
const EXTRA = { name: "more-ratings.csv", mimeType: "text/csv", buffer: Buffer.from("Date,Name,Year,Letterboxd URI,Rating\n2022-10-31,The Wailing,2016,https://boxd.it/w1,4\n") };
const IMDB = { name: "ratings.csv", mimeType: "text/csv", buffer: Buffer.from(
  "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n" +
  "tt14895576,9,2023-09-01,Tiger Stripes,Tiger Stripes,https://www.imdb.com/title/tt14895576/,Movie,6.5,95,2023,Horror,1000,2023-05-21,Amanda Nell Eu\n",
) };

let server, tmdb, b, linh;
before(async () => {
  tmdb = await startTmdbMock();
  server = await startServer({ env: tmdb.env });
  b = await openBrowser();
  linh = await b.page(server.base);
  await linh.login("linh");
});
after(async () => { await b?.close(); await server?.stop(); await tmdb?.close(); });

const uid = (u) => server.sql("SELECT id FROM users WHERE username = ?", u)[0].id;
const points = (u) => server.sql("SELECT points FROM users WHERE username = ?", u)[0].points;

async function upload(p, files) {
  await p.go("/settings/import");
  await p.setInputFiles("#import-file", files);
  await Promise.all([p.waitForURL(/\/settings\/import\/\d+$/), p.click("button:has-text('Read file')")]);
}
async function findAndImport(p) {
  const find = p.locator("button:has-text('more on TMDB')");
  if (await find.count()) {
    await find.click();
    await find.waitFor({ state: "detached" });
  }
  await p.click("button:has-text('Import')");
  return (await p.locator('[role="status"]', { hasText: "Done!" }).innerText()).trim();
}

test("Letterboxd export: preview, TMDB look-up, import, no points, no duplicates", async () => {
  const before = points("linh");
  await linh.go("/settings");
  await linh.click("a:has-text('Import from Letterboxd or IMDb')");
  await upload(linh, [ZIP, EXTRA]);
  const main = linh.locator("main");
  assert.match(await main.innerText(), /Diary entries\s*3/);
  assert.match(await main.innerText(), /Watchlist\s*2/);
  assert.match(await main.innerText(), /5 of 9 titles are in our catalogue/);

  const done = await findAndImport(linh);
  // Diary: Ola Bola, Satan's Slaves (via its original title), Crazy Rich Asians; undated: Parasite (liked), The Wailing (TMDB). Watchlist: Exhuma.
  assert.match(done, /Added to your diary: 5 · Reviews: 1 · Watchlist: 1/);
  const logs = server.sql(
    "SELECT f.slug, l.watched_on, l.rating, l.liked, l.rewatch, l.source FROM logs l JOIN films f ON f.id = l.film_id WHERE l.user_id = ? AND l.source = 'letterboxd' ORDER BY f.slug", uid("linh"),
  ).map((r) => ({ ...r }));
  assert.deepEqual(logs.map((l) => l.slug), ["crazy-rich-asians-2018", "ola-bola-2016", "parasite-2019", "satans-slaves-2017", "the-wailing-2016"]);
  assert.deepEqual(logs.find((l) => l.slug === "satans-slaves-2017"), { slug: "satans-slaves-2017", watched_on: "2024-05-09", rating: 5, liked: 0, rewatch: 1, source: "letterboxd" });
  assert.equal(logs.find((l) => l.slug === "parasite-2019").liked, 1);
  assert.equal(logs.find((l) => l.slug === "the-wailing-2016").rating, 4);
  const review = server.sql("SELECT r.id, r.body, r.created_at FROM reviews r JOIN films f ON f.id = r.film_id WHERE r.user_id = ? AND f.slug = 'satans-slaves-2017' AND r.source = 'letterboxd'", uid("linh"))[0];
  assert.equal(review.body, 'The bell.\n\nTHE BELL. Joko Anwar & co, "masters".');
  assert.equal(review.created_at, "2024-05-09 12:00:00", "keeps its original date, so it doesn't flood today's feed");
  assert.equal(server.sql("SELECT tmdb_id FROM films WHERE slug = 'the-wailing-2016'")[0].tmdb_id, 293670, "TMDB title added to the catalogue");
  assert.equal(points("linh"), before, "imports earn no KP");
  assert.equal(server.sql("SELECT COUNT(*) n FROM import_titles")[0].n, 0, "matching scratch data is cleared");

  // The same export again adds nothing.
  await upload(linh, [ZIP, EXTRA]);
  assert.match(await findAndImport(linh), /Added to your diary: 0 · Reviews: 0 · Watchlist: 0/);
  assert.equal(server.sql("SELECT COUNT(*) n FROM logs WHERE user_id = ? AND source = 'letterboxd'", uid("linh"))[0].n, 5);
});

test("IMDb ratings: matched by IMDb id through TMDB, rating halved", async () => {
  await upload(linh, [IMDB]);
  assert.match(await findAndImport(linh), /Added to your diary: 1 /);
  const row = server.sql("SELECT l.rating, l.watched_on, l.source FROM logs l JOIN films f ON f.id = l.film_id WHERE l.user_id = ? AND f.slug = 'tiger-stripes-2023'", uid("linh"))[0];
  assert.deepEqual({ ...row }, { rating: 4.5, watched_on: "2023-09-01", source: "imdb" });
});

test("bad uploads are refused with a reason", async () => {
  await linh.go("/settings/import");
  await linh.setInputFiles("#import-file", { name: "notes.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2\n") });
  await linh.click("button:has-text('Read file')");
  assert.match(await linh.locator("form [role=alert]").innerText(), /couldn't find any films/);
  const other = await b.page(server.base);
  await other.login("budi");
  const job = server.sql("SELECT id FROM import_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 1", uid("linh"))[0].id;
  assert.equal((await other.go(`/settings/import/${job}`)).status(), 404, "someone else's import");
  await other.context().close();
});

test("Letterboxd-format export of diary and watchlist", async () => {
  const diary = await (await linh.request.get(server.base + "/api/me/export/letterboxd?what=diary")).text();
  const [head, ...rows] = diary.trim().split("\n");
  assert.equal(head, "Title,Year,tmdbID,imdbID,Rating,WatchedDate,Rewatch,Review");
  assert.ok(rows.some((r) => r.startsWith("Satan's Slaves,2017,") && r.includes("2024-05-09,true") && r.includes('"The bell.')), "review travels with its diary entry");
  assert.ok(rows.some((r) => r.startsWith("The Wailing,2016,293670,tt5215952,4,")));
  const wl = await (await linh.request.get(server.base + "/api/me/export/letterboxd?what=watchlist")).text();
  assert.match(wl, /^Title,Year,tmdbID,imdbID\n/);
  assert.match(wl, /\nExhuma,2024,/);
  assert.equal((await fetch(server.base + "/api/me/export/letterboxd")).status, 401);
});

test("inbox: bell count, history with links, read on open; @mentions notify and link", async () => {
  // budi comments on aisyah's review, mentioning linh and aisyah (aisyah already gets the comment notice).
  const budi = await b.page(server.base);
  await budi.login("budi");
  const reviewId = server.sql("SELECT r.id FROM reviews r JOIN users u ON u.id = r.user_id WHERE u.username = 'aisyah' ORDER BY r.id LIMIT 1")[0].id;
  await budi.go(`/review/${reviewId}`);
  await budi.fill("#comment-body", "Agree with @aisyah, and @Linh you have to see this.");
  await budi.click("button:has-text('Post')");
  await budi.waitForFunction(() => document.getElementById("comment-body")?.value === "");
  const mentionLink = budi.locator("#comments a[href='/u/linh']", { hasText: "@Linh" });
  await budi.reload();
  assert.equal(await mentionLink.count(), 1, "mention renders as a profile link");
  const kinds = (u) => server.sql("SELECT kind FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1", uid(u))[0]?.kind;
  assert.equal(kinds("linh"), "mention");
  assert.equal(kinds("aisyah"), "comment");
  assert.equal(server.sql("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND kind = 'mention'", uid("aisyah"))[0].n, 0, "no double notice for the review author");
  await budi.context().close();

  await linh.go("/");
  const bell = linh.locator("header a[href='/notifications']");
  const label = await bell.getAttribute("aria-label");
  assert.match(label, /Notifications, \d+ unread/);
  await bell.click();
  await linh.waitForURL(/\/notifications$/);
  const item = linh.locator("main li", { hasText: "mentioned you in a comment" }).first();
  assert.equal(await item.locator("a").getAttribute("href"), `/review/${reviewId}#comments`);
  assert.match(await item.innerText(), /mentioned you in a comment new/i);
  assert.match(await linh.locator("main").innerText(), /Import finished/);
  // Opening the inbox clears the bell.
  await linh.waitForFunction(() => document.querySelector("header a[href='/notifications']")?.getAttribute("aria-label") === "Notifications");
  await item.locator("a").click();
  await linh.waitForURL(new RegExp(`/review/${reviewId}`));
  assert.deepEqual(b.errors, []);
});
