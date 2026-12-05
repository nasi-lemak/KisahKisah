// Two-step sign-in (TOTP): setup with a real authenticator code, sign-in with a code or a
// recovery code, replay protection, password reset still asking for the code, and turning it off.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { openBrowser, startServer } from "./harness.mjs";

// What an authenticator app does (RFC 6238, SHA-1, 6 digits, 30-second steps).
const b32 = (s) => {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, v = 0;
  const out = [];
  for (const c of s) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
};
const stepNow = () => Math.floor(Date.now() / 30000);
const codeAt = (secret, step) => {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", b32(secret)).update(msg).digest();
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
};
/** A 6-digit code that is certainly not valid anywhere near now. */
const wrongCode = (secret) => {
  const near = new Set([-2, -1, 0, 1, 2].map((d) => codeAt(secret, stepNow() + d)));
  for (const c of ["000000", "123456", "999999", "424242"]) if (!near.has(c)) return c;
  throw new Error("unreachable");
};

let server, b;
let secret, setupCode, recovery, s, f;
const aisyah = () => server.sql("SELECT id, totp_secret, totp_last_step, totp_enabled_at FROM users WHERE username = 'aisyah'")[0];
const path = (p) => new URL(p.url()).pathname;

before(async () => { server = await startServer(); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

test("/login/verify without a pending sign-in goes back to the password step", async () => {
  const p = await b.page(server.base);
  await p.go("/login/verify");
  assert.equal(path(p), "/login");
});

test("setup: QR + key, wrong code rejected, right code turns it on and signs out other devices", async () => {
  const a = await b.page(server.base);
  await a.login("aisyah");
  assert.equal(path(a), "/");
  const other = await b.page(server.base);
  await other.login("aisyah");
  assert.equal(path(other), "/");

  await a.go("/settings");
  await a.click("button:has-text('Set up two-step sign-in')");
  secret = (await a.locator("[data-testid=totp-secret]").innerText()).trim();
  assert.equal(await a.locator("[aria-label='QR code for your authenticator app'] svg").count(), 1);
  assert.equal(secret.length, 32);
  assert.match(secret, /^[A-Z2-7]+$/);

  await a.fill("input[aria-label='Code from your app']", wrongCode(secret));
  await a.click("button:has-text('Turn on')");
  await a.waitForSelector("text=didn't match");
  assert.equal(aisyah().totp_enabled_at, null);

  setupCode = codeAt(secret, stepNow());
  await a.fill("input[aria-label='Code from your app']", setupCode);
  await a.click("button:has-text('Turn on')");
  await a.waitForSelector("text=Two-step sign-in is on");
  recovery = (await a.locator("[aria-label='Recovery codes'] li").allInnerTexts()).map((x) => x.trim());
  assert.equal(recovery.length, 10);
  for (const rc of recovery) assert.match(rc, /^[a-z0-9]{4}-[a-z0-9]{4}$/);

  const u = aisyah();
  assert.ok(u.totp_enabled_at);
  assert.ok(u.totp_secret.startsWith("v1."), "secret stored encrypted");
  assert.ok(!u.totp_secret.includes(secret), "secret not stored in plain text");
  assert.equal(codeAt(secret, u.totp_last_step), setupCode, "server recorded the step of the setup code");

  await other.go("/settings");
  assert.equal(path(other), "/login", "other device signed out");
});

test("sign-in asks for a code; wrong and replayed codes fail, a fresh code works", async () => {
  s = await b.page(server.base);
  await s.login("aisyah");
  assert.equal(path(s), "/login/verify", "password alone stops at the code step");

  await s.fill("#code", wrongCode(secret));
  await s.press("#code", "Enter");
  await s.waitForSelector("text=didn't work");

  // Replaying the setup code: reload so the error we wait for is a fresh one.
  const { totp_last_step: last } = aisyah();
  await s.go("/login/verify");
  assert.equal(await s.locator("text=didn't work").count(), 0);
  await s.fill("#code", setupCode);
  await s.press("#code", "Enter");
  await s.waitForSelector("text=didn't work");
  assert.equal(path(s), "/login/verify");
  assert.equal(aisyah().totp_last_step, last, "replay did not advance the used step");

  // A code for a step after the last accepted one, and inside the server's window (now-1..now+1).
  const next = Math.max(last + 1, stepNow());
  await s.fill("#code", codeAt(secret, next));
  await Promise.all([s.waitForURL((u) => u.pathname === "/"), s.press("#code", "Enter")]);
  assert.equal(aisyah().totp_last_step, next);
});

test("a recovery code works once, case-insensitively", async () => {
  const rc = await b.page(server.base);
  await rc.login("aisyah");
  assert.equal(path(rc), "/login/verify");
  await rc.fill("#code", recovery[0].toUpperCase());
  await Promise.all([rc.waitForURL((u) => u.pathname === "/"), rc.press("#code", "Enter")]);

  const rc2 = await b.page(server.base);
  await rc2.login("aisyah");
  await rc2.fill("#code", recovery[0]);
  await rc2.press("#code", "Enter");
  await rc2.waitForSelector("text=didn't work");
  assert.equal(path(rc2), "/login/verify");
  const left = server.sql("SELECT COUNT(*) n FROM recovery_codes r JOIN users u ON u.id = r.user_id WHERE u.username = 'aisyah' AND used_at IS NULL")[0].n;
  assert.equal(left, 9);
});

test("password reset still asks for the code and signs out earlier sessions", async () => {
  f = await b.page(server.base);
  await f.go("/forgot");
  await f.fill("#who", "aisyah");
  await f.click("button:has-text('Email me')");
  await f.waitForSelector("text=If an account matches");
  const body = server.sql("SELECT body FROM outbox WHERE to_addr = 'aisyah@example.com' ORDER BY id DESC LIMIT 1")[0].body;
  const link = body.match(/\/reset\/[A-Za-z0-9_-]+/)?.[0];
  assert.ok(link, "reset link in the email");

  await f.go(link);
  await f.fill("#password", "teh-o-ais-limau-99");
  await f.fill("#confirm", "teh-o-ais-limau-99");
  await Promise.all([f.waitForURL(/\/login\/verify/), f.click("button:has-text('Set new password')")]);

  const peek = await f.context().newPage();
  await peek.goto(server.base + "/settings");
  assert.match(path(peek), /^\/login/, "not signed in until the code is entered");
  await peek.close();

  await s.go("/settings");
  assert.match(path(s), /^\/login/, "reset signed out the earlier session");

  await f.go("/login/verify?next=%2Fsettings");
  await f.fill("#code", recovery[1]);
  await Promise.all([f.waitForURL(/\/settings/), f.press("#code", "Enter")]);
  assert.equal(path(f), "/settings");
});

test("turn off with password + recovery code", async () => {
  await f.go("/settings");
  await f.click("summary:has-text('Turn off')");
  await f.fill("#off-pw", "teh-o-ais-limau-99");
  await f.fill("#off-code", recovery[2]);
  await f.click("form button:has-text('Turn off')");
  await f.waitForSelector("text=Two-step sign-in is off");
  const u = aisyah();
  assert.equal(u.totp_enabled_at, null);
  assert.equal(u.totp_secret, null);
  assert.equal(server.sql("SELECT COUNT(*) n FROM recovery_codes WHERE user_id = ?", u.id)[0].n, 0);
  assert.deepEqual(b.errors, []);
});
