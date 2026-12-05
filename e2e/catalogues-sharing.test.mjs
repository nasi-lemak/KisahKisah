// Catalogues: share sheet, collaborators, unlisted visibility via share link, duplicating,
// franchise collections, the passport page and TV season info.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b, aisyah, shareUrl;
const page = () => b.page(server.base, { viewport: { width: 1280, height: 900 } });

before(async () => {
  server = await startServer();
  b = await openBrowser();
  aisyah = await page();
  await aisyah.login("aisyah");
});
after(async () => { await b?.close(); await server?.stop(); });

test("share sheet shows the catalogue's share link and QR", async () => {
  await aisyah.go("/lists/1");
  await aisyah.click("button:has-text('↗ Share')");
  await aisyah.waitForSelector("text=Scan with a phone camera");
  shareUrl = await aisyah.inputValue("input[aria-label='Share link']");
  const [{ share_token }] = server.sql("SELECT share_token FROM lists WHERE id = 1");
  assert.match(share_token, /^[0-9a-f]{10}$/);
  assert.equal(shareUrl, `${server.base}/l/${share_token}`);
  await aisyah.click("button[aria-label='Close']");
});

test("a collaborator can add titles", async () => {
  const budi = await page();
  await budi.login("budi");
  await budi.go("/lists/1");
  assert.equal(server.sql("SELECT COUNT(*) n FROM list_items i JOIN films f ON f.id = i.film_id WHERE i.list_id = 1 AND f.title = 'Agak Laen'")[0].n, 0, "not in the catalogue yet");
  await budi.fill("#add-title", "agak");
  await budi.click("button:has-text('Agak Laen')");
  await budi.waitForSelector("text=Added Agak Laen");
  await budi.go("/lists/1");
  assert.ok((await budi.locator("tbody a:has-text('Agak Laen')").count()) > 0, "row present");
  const rows = server.sql("SELECT u.username FROM list_items i JOIN films f ON f.id = i.film_id JOIN users u ON u.id = i.added_by WHERE i.list_id = 1 AND f.title = 'Agak Laen'");
  assert.deepEqual(rows.map((r) => r.username), ["budi"], "added once, by budi");
  await budi.context().close();
});

test("owner makes the catalogue unlisted", async () => {
  await aisyah.go("/lists/1");
  await aisyah.click("summary:has-text('Catalogue settings')");
  await aisyah.check("input[name=visibility][value=unlisted]");
  await aisyah.click("button:has-text('Save settings')");
  await aisyah.waitForSelector("text=Saved");
  assert.equal(server.sql("SELECT visibility FROM lists WHERE id = 1")[0].visibility, "unlisted");
});

test("non-collaborator: 404 by id, share link works, can duplicate", async () => {
  const tunde = await page();
  await tunde.login("tunde");
  assert.equal((await tunde.goto(server.base + "/lists/1")).status(), 404);
  const r = await tunde.goto(shareUrl);
  await tunde.waitForLoadState("networkidle");
  assert.equal(r.status(), 200);
  const saved = server.sql("SELECT COUNT(*) n FROM list_saves s JOIN users u ON u.id = s.user_id WHERE s.list_id = 1 AND u.username = 'tunde'")[0].n;
  assert.equal(await tunde.locator("button:has-text('✓ Saved')").count(), saved, "saved state matches the database");

  const [{ title }] = server.sql("SELECT title FROM lists WHERE id = 1");
  await Promise.all([tunde.waitForURL(/\/lists\/\d+/), tunde.click("button:has-text('Duplicate')")]);
  await tunde.waitForLoadState("networkidle");
  const id = Number(new URL(tunde.url()).pathname.match(/^\/lists\/(\d+)$/)?.[1]);
  assert.ok(id > 1, "duplicate is a new catalogue");
  assert.equal((await tunde.locator("h1").first().innerText()).trim(), `${title} (copy)`.slice(0, 120));
  await tunde.context().close();
});

test("anonymous: unlisted catalogue 404s by id but opens via the link", async () => {
  const anon = await page();
  assert.equal((await anon.goto(server.base + "/lists/1")).status(), 404);
  assert.equal((await anon.goto(shareUrl)).status(), 200);
  await anon.context().close();
});

test("franchise badge, collections, passport and TV seasons", async () => {
  await aisyah.go("/film/oldboy-2003");
  await aisyah.locator("#collection").scrollIntoViewIfNeeded();
  assert.equal(await aisyah.locator("a:has-text('Vengeance Trilogy · 2 of 3')").count(), 1, "oldboy franchise badge");

  await aisyah.go("/collections");
  await Promise.all([aisyah.waitForURL(/\/lists\/\d+/), aisyah.locator("#the-raid button:has-text('Save as a catalogue')").click()]);
  assert.equal((await aisyah.locator("h1").first().innerText()).trim(), "The Raid");

  assert.equal((await aisyah.go("/u/aisyah/passport")).status(), 200);
  await aisyah.mouse.wheel(0, 650);

  await aisyah.go("/film/squid-game-2021");
  assert.equal(await aisyah.locator("text=3 seasons · ended").count(), 1, "squid game season info");
  assert.deepEqual(b.errors, []);
});
