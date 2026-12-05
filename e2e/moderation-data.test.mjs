// Moderation and member data: reports and auto-hide, spoiler blur, the staff queue,
// suspension, blocking, data export and account deletion.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b;
let rv, rv2, cm, anon;
const pg = {};
const login = async (u) => { const p = await b.page(server.base); await p.login(u); assert.equal(new URL(p.url()).pathname, "/", `${u} signed in`); return p; };
const path = (p) => new URL(p.url()).pathname;
/** Wait until a DB condition holds (server actions finish after the click returns). */
const until = async (fn, what) => {
  for (const t = Date.now(); Date.now() - t < 10_000; await new Promise((r) => setTimeout(r, 100))) if (fn()) return;
  assert.fail(`timed out waiting for: ${what}`);
};
const report = async (p, scope, reason) => {
  const area = p.locator(scope).first();
  await area.locator("button:has-text('⚑')").first().click();
  await p.locator(`form:has(button:has-text('Send report')) input[value=${reason}]`).check();
  await p.click("button:has-text('Send report')");
  await p.waitForSelector(".toast-in", { timeout: 10000 });
  return (await p.locator(".toast-in").last().innerText()).replace(/\n|×/g, " ").trim();
};
const status = async (u) => (await (await b.page(server.base)).goto(server.base + u)).status();
const userId = (u) => server.sql("SELECT id FROM users WHERE username = ?", u)[0].id;

before(async () => {
  server = await startServer();
  b = await openBrowser();
  [rv] = server.sql("SELECT r.id, f.slug FROM reviews r JOIN users u ON u.id = r.user_id JOIN films f ON f.id = r.film_id WHERE u.username = 'aisyah' ORDER BY r.id LIMIT 1");
  [rv2] = server.sql("SELECT r.id FROM reviews r JOIN users u ON u.id = r.user_id WHERE u.username = 'budi' ORDER BY r.id LIMIT 1");
  anon = await b.page(server.base);
});
after(async () => { await b?.close(); await server?.stop(); });

test("reports: none on your own review; three reports auto-hide it from everyone but its author", async () => {
  for (const u of ["budi", "jiwoo", "camille", "aisyah"]) pg[u] = await login(u);
  const { budi, jiwoo, camille, aisyah } = pg;

  await aisyah.go(`/review/${rv.id}`);
  assert.equal(await aisyah.locator("article button:has-text('⚑')").count(), 0, "no report button on your own review");

  await budi.go(`/review/${rv.id}`);
  assert.match(await report(budi, "article", "spam"), /Thanks\. Our moderators will take a look\./);
  await jiwoo.go(`/review/${rv.id}`);
  await report(jiwoo, "article", "harassment");
  assert.equal(await status(`/review/${rv.id}`), 200, "after 2 reports, still public");

  await camille.go(`/review/${rv.id}`);
  await report(camille, "article", "hate");
  assert.ok(server.sql("SELECT hidden_at FROM reviews WHERE id = ?", rv.id)[0].hidden_at, "hidden in the DB");
  assert.equal(await status(`/review/${rv.id}`), 404, "after 3 reports, anonymous gets 404");
  await anon.go(`/film/${rv.slug}`);
  assert.equal(await anon.locator(`a[href='/review/${rv.id}']`).count(), 0, "not linked from the film page");

  await aisyah.go(`/review/${rv.id}`);
  assert.equal(await aisyah.locator("text=This review is hidden from everyone else").count(), 1, "author still sees it with a notice");
});

test("spoiler reports blur, don't hide", async () => {
  for (const u of ["jiwoo", "camille", "aisyah"]) { await pg[u].go(`/review/${rv2.id}`); await report(pg[u], "article", "spoiler"); }
  const s = server.sql("SELECT spoiler, hidden_at FROM reviews WHERE id = ?", rv2.id)[0];
  assert.equal(s.spoiler, 1);
  assert.equal(s.hidden_at, null);
});

test("comments can be reported", async () => {
  const { budi, jiwoo } = pg;
  await budi.go(`/review/${rv2.id}`);
  await budi.fill("textarea[name=body]", "Buy cheap followers at spam.example!");
  await budi.click("button:has-text('Post')");
  await budi.waitForSelector("text=Buy cheap followers");
  [cm] = server.sql("SELECT id FROM comments WHERE body LIKE 'Buy cheap%'");
  assert.ok(cm, "comment stored");
  await jiwoo.go(`/review/${rv2.id}`);
  await report(jiwoo, `#c${cm.id}`, "spam");
  assert.equal(server.sql("SELECT COUNT(*) n FROM reports WHERE target_type = 'comment' AND target_id = ? AND status = 'open'", cm.id)[0].n, 1);
});

test("staff queue: restore a review, remove a comment; author and reporter are told", async () => {
  const k = pg.kurator = await login("kurator");
  await k.go("/admin/reports");
  const groups = await k.locator("article[data-report]").evaluateAll((els) => els.map((e) => e.getAttribute("data-report")));
  assert.deepEqual(groups, [`review-${rv.id}`, `review-${rv2.id}`, `comment-${cm.id}`]);

  await k.locator(`article[data-report='review-${rv.id}'] button[value=restore]`).click();
  await k.waitForLoadState("networkidle");
  await until(() => server.sql("SELECT hidden_at FROM reviews WHERE id = ?", rv.id)[0].hidden_at === null, "review restored");
  assert.equal(await status(`/review/${rv.id}`), 200, "restored review public again");

  await k.go("/admin/reports");
  const cart = k.locator(`article[data-report='comment-${cm.id}']`);
  await cart.locator("input[name=note]").fill("Spam");
  await cart.locator("button[value=hide]").click();
  await k.waitForLoadState("networkidle");
  await until(() => server.sql("SELECT hidden_at FROM comments WHERE id = ?", cm.id)[0].hidden_at !== null, "comment hidden");

  await anon.go(`/review/${rv2.id}`);
  assert.equal(await anon.locator("text=Buy cheap followers").count(), 0, "removed comment hidden from others");
  await pg.budi.go(`/review/${rv2.id}`);
  assert.equal(await pg.budi.locator("text=Buy cheap followers").count(), 1, "its author still sees it");
  const titles = server.sql("SELECT title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'budi' AND kind = 'moderation'").map((x) => x.title);
  assert.ok(titles.includes("Your comment was removed"), `author notified: ${titles}`);
  assert.equal(server.sql("SELECT COUNT(*) n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'jiwoo' AND title = 'Thanks for your report'")[0].n, 1, "reporter thanked");
});

test("suspension signs the member out, refuses sign-in and marks the profile", async () => {
  const { budi, kurator: k } = pg;
  const nong = await login("nong");
  const nongId = userId("nong");
  await budi.go("/u/nong");
  await report(budi, "main", "harassment");
  await k.go("/admin/reports");
  const nart = k.locator(`article[data-report='user-${nongId}']`);
  await nart.locator("input[name=note]").fill("Repeated harassment");
  await nart.locator("button[value=suspend]").click();
  await k.waitForLoadState("networkidle");
  await until(() => server.sql("SELECT suspended_at FROM users WHERE id = ?", nongId)[0].suspended_at !== null, "nong suspended");

  await nong.go("/settings");
  assert.match(path(nong), /^\/login/, "suspended member signed out");
  await nong.go("/login");
  await nong.fill("#username", "nong");
  await nong.fill("#password", "kisah123");
  await nong.press("#password", "Enter");
  await nong.waitForSelector("text=This account is suspended");
  assert.match(await nong.locator("text=This account is suspended").first().innerText(), /Repeated harassment/);

  await anon.go("/u/nong");
  assert.equal(await anon.locator("text=This account is suspended").count(), 1, "public profile says suspended");
  assert.ok(server.sql("SELECT COUNT(*) n FROM reviews WHERE user_id = ?", nongId)[0].n > 0, "nong's reviews still exist (hidden, not deleted)");
});

test("blocking turns comments off and hides the blocked member's reviews", async () => {
  const { budi } = pg;
  const linh = await login("linh");
  const { slug } = server.sql("SELECT f.slug FROM reviews r JOIN users u ON u.id = r.user_id JOIN films f ON f.id = r.film_id WHERE u.username = 'budi' AND r.hidden_at IS NULL LIMIT 1")[0];
  await linh.go(`/film/${slug}`);
  assert.ok(await linh.locator("a[href^='/u/budi']").count() > 0, "before blocking, budi's review shows on the film page");
  await linh.go("/u/budi");
  await linh.click("button:has-text('Block')");
  await linh.waitForSelector("button:has-text('Unblock')");
  const [lr] = server.sql("SELECT r.id FROM reviews r JOIN users u ON u.id = r.user_id WHERE u.username = 'linh' LIMIT 1");
  await budi.go(`/review/${lr.id}`);
  assert.equal(await budi.locator("textarea[name=body]").count(), 0, "blocked member sees no comment box");
  assert.equal(await budi.locator("text=comments are off here").count(), 1);
  await linh.go(`/film/${slug}`);
  assert.equal(await linh.locator("a[href^='/u/budi']").count(), 0, "blocker no longer sees the blocked member's reviews");
});

test("data export", async () => {
  const id = userId("aisyah");
  const ex = await pg.aisyah.request.get(server.base + "/api/me/export");
  assert.equal(ex.status(), 200);
  assert.match(ex.headers()["content-disposition"], /^attachment; filename="kisahkisah-aisyah-\d{4}-\d{2}-\d{2}\.json"$/);
  const j = await ex.json();
  assert.ok(Object.keys(j.data).length > 0);
  assert.equal(j.data.reviews?.length, server.sql("SELECT COUNT(*) n FROM reviews WHERE user_id = ?", id)[0].n);
  assert.ok(j.data.reviews.length > 0);
  assert.equal(j.data.logs?.length, server.sql("SELECT COUNT(*) n FROM logs WHERE user_id = ?", id)[0].n);
  assert.ok(j.data.logs.length > 0);
  assert.equal("password_hash" in j.account, false);
  assert.equal("sessions" in j.data, false);
});

test("account deletion anonymises the member and removes their content", async () => {
  const id = userId("weijie");
  const w = await login("weijie");
  await w.go("/settings");
  await w.click("summary:has-text('Delete my account')");
  await w.fill("#del-confirm", "someone");
  await w.fill("#del-pw", "kisah123");
  await w.click("button:has-text('Delete my account')");
  await w.waitForSelector("text=Type your username");
  await w.fill("#del-confirm", "weijie");
  await Promise.all([w.waitForURL(/goodbye/), w.click("button:has-text('Delete my account')")]);

  const gone = server.sql("SELECT username, email, display_name, deleted_at FROM users WHERE id = ?", id)[0];
  assert.match(gone.username, /^deleted-\d+-[a-f0-9]+$/);
  assert.equal(gone.email, null);
  assert.equal(gone.display_name, "Deleted member");
  assert.ok(gone.deleted_at);
  assert.equal(server.sql("SELECT (SELECT COUNT(*) FROM reviews WHERE user_id = ?) + (SELECT COUNT(*) FROM logs WHERE user_id = ?) n", id, id)[0].n, 0);
  assert.equal(await status("/u/weijie"), 404);

  const w2 = await b.page(server.base);
  await w2.go("/login");
  await w2.fill("#username", "weijie");
  await w2.fill("#password", "kisah123");
  await w2.press("#password", "Enter");
  await w2.waitForSelector("text=Wrong username or password");
  assert.equal(path(w2), "/login");
});

test("an artist account with business records deletes cleanly", async () => {
  const id = userId("nadia");
  const nadia = await login("nadia");
  await nadia.go("/settings");
  await nadia.click("summary:has-text('Delete my account')");
  await nadia.fill("#del-confirm", "nadia");
  await nadia.fill("#del-pw", "kisah123");
  await Promise.all([nadia.waitForURL(/goodbye/), nadia.click("button:has-text('Delete my account')")]);
  assert.ok(server.sql("SELECT deleted_at FROM users WHERE id = ?", id)[0].deleted_at);
  assert.deepEqual(b.errors, []);
});
