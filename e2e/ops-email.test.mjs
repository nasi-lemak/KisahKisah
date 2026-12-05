// Email settings, weekly digest, unsubscribe links, the metrics page and the server error log.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

const CRON = "test-cron-secret";
let server, b;
before(async () => { server = await startServer({ env: { CRON_SECRET: CRON } }); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

const prefs = (username) => JSON.parse(server.sql("SELECT email_prefs p FROM users WHERE username = ?", username)[0].p || "{}");
const cron = async () => (await fetch(server.base + "/api/cron", { method: "POST", headers: { authorization: `Bearer ${CRON}` } })).json();
async function until(check, what) {
  for (let i = 0; i < 60; i++) { if (check()) return; await new Promise((r) => setTimeout(r, 250)); }
  assert.fail(`timed out waiting for ${what}`);
}
const digests = (to) => server.sql("SELECT body FROM outbox WHERE to_addr = ? AND subject LIKE 'Your week on KisahKisah%' ORDER BY id", to);

test("email switches in Settings save straight away and stick", async () => {
  const p = await b.page(server.base);
  await p.login("aisyah");
  await p.go("/settings#email");
  const digest = p.locator("#email-digest");
  assert.equal(await digest.isChecked(), true, "digest is on by default");
  assert.equal(await p.locator("#email-news").isChecked(), false, "news is opt-in");
  await digest.uncheck();
  await p.locator('#email [role="status"]', { hasText: "Saved" }).waitFor();
  assert.equal(prefs("aisyah").digest, false);
  await p.reload();
  assert.equal(await p.locator("#email-digest").isChecked(), false);
  await p.locator("#email-digest").check();
  await p.locator('#email [role="status"]', { hasText: "Saved" }).waitFor();
  assert.equal(prefs("aisyah").digest, true);
  await p.context().close();
});

test("weekly digest: only with news, at most weekly, with a working unsubscribe link", async () => {
  // Quiet members get nothing; aisyah has two fresh notifications plus a stale one and a security notice.
  server.sql("DELETE FROM notifications");
  server.sql("UPDATE users SET digest_sent_at = NULL");
  const uid = server.sql("SELECT id FROM users WHERE username = 'aisyah'")[0].id;
  server.sql("INSERT INTO notifications (user_id, kind, icon, title, body) VALUES (?, 'follow', '👋', 'Budi followed you', '')", uid);
  server.sql("INSERT INTO notifications (user_id, kind, icon, title, body) VALUES (?, 'comment', '💬', 'Mei commented on your review', 'Agreed!')", uid);
  server.sql("INSERT INTO notifications (user_id, kind, icon, title, body, created_at) VALUES (?, 'comment', '💬', 'Old news', '', datetime('now', '-20 days'))", uid);
  server.sql("INSERT INTO notifications (user_id, kind, icon, title, body) VALUES (?, 'security', '🔐', 'Password changed', '')", uid);

  const ran = await cron();
  assert.equal(ran.ok, true);
  assert.match(ran.ran.digest, /^1 sent/);
  const [mail] = digests("aisyah@example.com");
  assert.ok(mail, "aisyah got a digest");
  assert.match(mail.body, /Budi followed you/);
  assert.match(mail.body, /Mei commented on your review — Agreed!/);
  assert.doesNotMatch(mail.body, /Old news|Password changed/);
  assert.equal(digests("budi@example.com").length, 0, "nothing happened to budi, so no email");

  // A second run in the same week sends nothing more.
  assert.match((await cron()).ran.digest, /^0 sent/);
  assert.equal(digests("aisyah@example.com").length, 1);

  // The footer link: a confirm page (scanners only GET), then done.
  const link = mail.body.match(/(http\S+\/unsubscribe\?\S+)/)[1];
  const path = link.slice(link.indexOf("/unsubscribe"));
  const anon = await b.page(server.base);
  await anon.go(path);
  assert.match(await anon.locator("h1").innerText(), /Stop the weekly digest\?/);
  assert.equal(prefs("aisyah").digest, true, "opening the link alone changes nothing");
  await Promise.all([anon.waitForURL(/done=1/), anon.click("button:has-text('Unsubscribe')")]);
  assert.match(await anon.locator("h1").innerText(), /Done/);
  assert.equal(prefs("aisyah").digest, false);

  // Tampered links are refused, on the page and on the one-click endpoint.
  await anon.go(path.replace(/s=[^&]+/, "s=forged"));
  assert.match(await anon.locator("h1").innerText(), /isn't valid/);
  const bad = await fetch(server.base + "/api" + path.replace(/s=[^&]+/, "s=forged"), { method: "POST" });
  assert.equal(bad.status, 400);

  // RFC 8058 one-click POST works for a valid signature (re-enable first to see it flip).
  server.sql("UPDATE users SET email_prefs = '{}' WHERE id = ?", uid);
  const ok = await fetch(server.base + "/api" + path, { method: "POST" });
  assert.equal(ok.status, 200);
  assert.equal(prefs("aisyah").digest, false);
  await anon.context().close();
});

test("opted-out members get no digest", async () => {
  const uid = server.sql("SELECT id FROM users WHERE username = 'budi'")[0].id;
  server.sql("UPDATE users SET digest_sent_at = NULL, email_prefs = '{\"digest\":false}' WHERE id = ?", uid);
  server.sql("INSERT INTO notifications (user_id, kind, icon, title, body) VALUES (?, 'follow', '👋', 'Someone followed you', '')", uid);
  await cron();
  assert.equal(digests("budi@example.com").length, 0);
});

test("metrics page and server error log", async () => {
  // Members can't throw the test error.
  const member = await b.page(server.base);
  await member.login("budi");
  const denied = await member.evaluate(async () => (await fetch("/api/admin/test-error", { method: "POST" })).status);
  assert.equal(denied, 403);
  await member.context().close();

  const k = await b.page(server.base);
  await k.login("kurator");
  assert.equal((await k.go("/admin/metrics")).status(), 200);
  assert.match(await k.locator("main").innerText(), /Members/);

  await k.go("/admin/errors");
  await k.click("button:has-text('Send a test error')");
  await k.locator('[role="status"]', { hasText: "Sent" }).waitFor();
  const entry = k.locator("details", { hasText: "Test error from /admin/errors" });
  await entry.waitFor();
  const row = server.sql("SELECT count, route, resolved_at FROM error_log WHERE message LIKE 'Test error%'")[0];
  assert.equal(row.count, 1);
  assert.equal(row.route, "/api/admin/test-error");
  assert.equal(row.resolved_at, null);

  // Resolve, then a repeat reopens it and bumps the count.
  await entry.locator("summary").click();
  await entry.locator("button:has-text('Mark resolved')").click();
  await until(() => server.sql("SELECT resolved_at FROM error_log WHERE message LIKE 'Test error%'")[0].resolved_at, "resolve");
  await k.click("button:has-text('Send a test error')");
  await until(() => server.sql("SELECT count FROM error_log WHERE message LIKE 'Test error%'")[0].count === 2, "second occurrence");
  const again = server.sql("SELECT count, resolved_at FROM error_log WHERE message LIKE 'Test error%'")[0];
  assert.equal(again.count, 2);
  assert.equal(again.resolved_at, null);

  // Redirects and not-found pages are not errors.
  await k.go("/film/no-such-film");
  assert.equal(server.sql("SELECT COUNT(*) n FROM error_log")[0].n, 1);
  assert.deepEqual(b.errors, []);
  await k.context().close();
});

test("reminder emails off: the in-app notice still comes, the email doesn't", async () => {
  const uid = server.sql("SELECT id FROM users WHERE username = 'linh'")[0].id;
  const film = server.sql("SELECT id, title FROM films WHERE slug = 'exhuma-2024'")[0];
  server.sql("UPDATE films SET release_date = date('now') WHERE id = ?", film.id);
  server.sql("UPDATE users SET email_prefs = '{\"reminders\":false}' WHERE id = ?", uid);
  server.sql("INSERT INTO reminders (user_id, target) VALUES (?, ?)", uid, `film:${film.id}`);
  assert.match((await cron()).ran.reminders, /^1 sent, 0 emailed/);
  assert.equal(server.sql("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND kind = 'reminder'", uid)[0].n, 1);
  assert.equal(server.sql("SELECT COUNT(*) n FROM outbox WHERE to_addr = 'linh@example.com' AND subject LIKE 'Out today:%'")[0].n, 0);
});
