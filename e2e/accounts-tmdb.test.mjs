// Accounts (register, email confirmation, password change, sign-in throttling, password reset)
// and the TMDB integration (catalogue enrichment, importing a title from search).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer, startTmdbMock } from "./harness.mjs";

let server, b, tmdb;
before(async () => {
  tmdb = await startTmdbMock();
  server = await startServer({ env: tmdb.env });
  b = await openBrowser();
});
after(async () => { await b?.close(); await server?.stop(); await tmdb?.close(); });

const lastMail = (to) => server.sql("SELECT subject, body FROM outbox WHERE to_addr = ? ORDER BY id DESC LIMIT 1", to)[0];
// The page can still show the previous submission's answer, so poll the outbox for the mail.
const waitMail = async (to) => {
  for (let i = 0; i < 60; i++) { const m = lastMail(to); if (m) return m; await new Promise((res) => setTimeout(res, 250)); }
};
const linkIn = (body) => body.match(/https?:\/\/\S+\/(verify|reset)\/[A-Za-z0-9_-]+/)[0].replace(/^https?:\/\/[^/]+/, "");
// Submits the sign-in form without waiting for a redirect (some attempts are meant to fail).
const tryLogin = async (p, u, pw = "kisah123") => { await p.go("/login"); await p.fill("#username", u); await p.fill("#password", pw); await p.click("button:has-text('Sign in')"); };
const notice = (p) => p.locator("p.rounded-md").last().innerText();

let r; // rina's page, reused by the TMDB section

test("register: password and duplicate-email checks, email confirmation", async () => {
  r = await b.page(server.base);
  await r.go("/register");
  const fill = async (u, e, pw) => { await r.fill("#username", u); await r.fill("#email", e); await r.fill("#password", pw); };
  await fill("rina", "rina@example.net", "password123"); await r.click("button:has-text('Create account')");
  await r.waitForSelector("text=too common");
  await fill("rina", "aisyah@example.com", "teh-tarik-kurang-manis"); await r.click("button:has-text('Create account')");
  await r.waitForSelector("text=already has an account");
  await fill("rina", "Rina@Example.net", "teh-tarik-kurang-manis");
  await Promise.all([r.waitForURL(/\/welcome/), r.click("button:has-text('Create account')")]);
  const vm = lastMail("rina@example.net");
  assert.ok(vm, "verification mail sent to the normalised (lower-case) address");
  assert.equal(vm.subject, "Confirm your email for KisahKisah");
  await r.go("/settings");
  assert.ok((await r.locator("text=not confirmed").count()) > 0, "settings shows email not confirmed");
  await r.go(linkIn(vm.body));
  assert.ok((await r.locator("text=ri••@example.net").count()) > 0, "verify page masks the address");
  await r.click("button:has-text('Confirm my email')"); await r.waitForSelector("text=is confirmed");
  await r.go(linkIn(vm.body));
  assert.ok((await r.locator("text=expired or was already used").count()) > 0, "verification link is single-use");
  await r.go("/settings");
  assert.ok((await r.locator("text=✓ confirmed").count()) > 0, "settings shows email confirmed");
});

test("change password: wrong current password rejected, change mails the user", async () => {
  await r.fill("#pw-current", "wrong-one-here"); await r.fill("#pw-new", "nasi-lemak-sambal-x2"); await r.fill("#pw-confirm", "nasi-lemak-sambal-x2");
  await r.click("button:has-text('Change password')"); await r.waitForSelector("text=current password is wrong");
  await r.fill("#pw-current", "teh-tarik-kurang-manis"); await r.click("button:has-text('Change password')");
  await r.waitForSelector("text=Other devices have been signed out");
  assert.equal(lastMail("rina@example.net").subject, "Your KisahKisah password was changed");
});

test("sign-in throttling blocks even the correct password after 5 failures", async () => {
  const t = await b.page(server.base);
  for (let i = 0; i < 5; i++) { await tryLogin(t, "budi", "nope-nope-" + i); await t.waitForSelector("text=Wrong username or password"); }
  await tryLogin(t, "budi"); await t.waitForSelector("text=Too many sign-in attempts");
  assert.match(await notice(t), /Too many sign-in attempts/);
  assert.match(t.url(), /\/login/);
});

test("password reset: same answer for unknown accounts, signs out other sessions, clears lockout", async () => {
  const other = await b.page(server.base);
  const fg = await b.page(server.base);
  await fg.go("/forgot");
  await fg.fill("#who", "nobody-here"); await fg.click("button:has-text('Email me')"); await fg.waitForSelector("text=If an account matches");
  await fg.fill("#who", "BUDI@example.com"); await fg.click("button:has-text('Email me')"); await fg.waitForSelector("text=If an account matches");
  const rm = await waitMail("budi@example.com");
  assert.ok(rm, "reset mail sent to budi");
  assert.equal(rm.subject, "Reset your KisahKisah password");
  const resetUrl = linkIn(rm.body);

  // jiwoo signs in elsewhere, then resets: the other session is revoked
  await tryLogin(other, "jiwoo"); await other.waitForURL(server.base + "/");
  await fg.go("/forgot"); await fg.fill("#who", "jiwoo"); await fg.click("button:has-text('Email me')"); await fg.waitForSelector("text=If an account matches");
  const jr = linkIn(lastMail("jiwoo@example.com").body);
  await fg.go(jr); await fg.fill("#password", "kimchi-jjigae-4ever"); await fg.fill("#confirm", "kimchi-jjigae-4ever");
  await Promise.all([fg.waitForURL(/settings\?reset=1/), fg.click("button:has-text('Set new password')")]);
  await other.go("/settings");
  assert.match(other.url(), /\/login/, "jiwoo's other device is signed out");
  await fg.go(jr);
  assert.ok((await fg.locator("text=expired or was already used").count()) > 0, "reset link is single-use");

  // budi: the reset clears the sign-in lockout
  const bb = await b.page(server.base);
  await bb.go(resetUrl); await bb.fill("#password", "rendang-padang-asli"); await bb.fill("#confirm", "rendang-padang-asli");
  await Promise.all([bb.waitForURL(/settings\?reset=1/), bb.click("button:has-text('Set new password')")]);
  const b2 = await b.page(server.base);
  await tryLogin(b2, "budi@example.com", "rendang-padang-asli");
  await b2.waitForURL(server.base + "/");
  assert.equal(new URL(b2.url()).pathname, "/");
});

test("TMDB: match the catalogue, import a title from search", async () => {
  const k = await b.page(server.base);
  await k.login("kurator");
  await k.go("/admin/catalog");
  const stats = await k.locator(".glass.p-4.text-center").allInnerTexts();
  assert.ok(stats.length > 0, "catalogue stats tiles shown");
  await k.click("button:has-text('Match catalogue to TMDB')");
  await k.waitForSelector(".toast-in:has-text('matched')", { timeout: 60000 });
  assert.match(await k.locator(".toast-in").last().innerText(), /matched/);
  await k.go("/film/tiger-stripes-2023");
  assert.ok((await k.locator("text=1h 35m").count()) > 0, "tiger stripes runtime from TMDB");
  assert.ok((await k.locator("text=Zafreen Zairizal").count()) > 0, "tiger stripes cast from TMDB");

  await r.go("/films?q=wailing");
  assert.ok((await r.locator("text=Not here yet? From TMDB").count()) > 0, "TMDB section on search");
  await Promise.all([r.waitForURL(/\/film\/the-wailing-2016/), r.click("button:has-text('Add to KisahKisah')")]);
  assert.equal(new URL(r.url()).pathname, "/film/the-wailing-2016");
  assert.ok((await r.locator("text=2h 36m").count()) > 0, "imported runtime");
  assert.ok((await r.locator("text=곡성").count()) > 0, "imported original title");
  await r.go("/films?q=wailing");
  assert.ok((await r.locator("text=Already here").count()) > 0, "search marks the title as already here");

  await k.go("/admin/outbox");
  assert.ok((await k.locator("article").count()) > 0, "outbox shows dev mails");
  assert.deepEqual(b.errors, []);
});
