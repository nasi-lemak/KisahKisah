// Interface languages (browser language, the picker, the account setting), security headers,
// the health endpoint and S3-compatible media storage.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fixture, openBrowser, startS3Mock, startServer } from "./harness.mjs";

let server, b, s3;
before(async () => {
  s3 = await startS3Mock();
  server = await startServer({ env: s3.env });
  b = await openBrowser();
});
after(async () => { await b?.close(); await server?.stop(); await s3?.close(); });

let fresh;

test("browser language picks the interface language", async () => {
  const th = await b.page(server.base, { locale: "th-TH", extraHTTPHeaders: { "accept-language": "th-TH,th;q=0.9,en;q=0.5" } });
  await th.go("/");
  assert.equal(await th.getAttribute("html", "lang"), "th");
  const nav = (await th.locator("header nav").first().innerText()).replace(/\n/g, " | ");
  assert.match(nav, /ภาพยนตร์และซีรีส์/);
  assert.match(await th.locator("h1").first().innerText(), /[\u0E00-\u0E7F]/, "hero in Thai");

  const fil = await b.page(server.base, { extraHTTPHeaders: { "accept-language": "fil-PH" } });
  await fil.go("/login");
  const h1 = await fil.locator("h1").innerText(), lang = await fil.getAttribute("html", "lang"), label = await fil.locator("label[for=username]").innerText();
  assert.equal(lang, "fil");
  assert.equal(h1, "Maligayang pagbabalik");
  assert.match(label, /username o email/i);
});

test("language picker sticks and follows the account to a new device", async () => {
  const p = await b.page(server.base);
  await p.go("/");
  await p.selectOption("#lang-picker", "ko"); await p.waitForFunction(() => document.documentElement.lang === "ko");
  assert.match(await p.locator("header nav").first().innerText(), /영화 & TV/);
  await p.go("/register");
  assert.match(await p.locator("h1").innerText(), /[\uAC00-\uD7A3]/, "register heading in Korean");
  assert.match(await p.locator("button[type=submit], button:has-text('KP')").last().innerText(), /계정 만들기/);
  await p.go("/login");
  await p.fill("#username", "aisyah"); await p.fill("#password", "kisah123");
  await Promise.all([p.waitForURL(server.base + "/"), p.click("form button:has-text('로그인')")]);
  assert.match(await p.locator("main p.text-sm").first().innerText(), /환영/, "signed-in home in Korean");
  await p.go("/settings"); await p.selectOption("#settings-lang", "ms"); await p.waitForFunction(() => document.documentElement.lang === "ms");

  fresh = await b.page(server.base, { extraHTTPHeaders: { "accept-language": "en-US" } });
  await fresh.goto(server.base + "/login"); await fresh.fill("#username", "aisyah"); await fresh.fill("#password", "kisah123");
  await Promise.all([fresh.waitForURL(server.base + "/"), fresh.press("#password", "Enter")]);
  await fresh.goto(server.base + "/");
  assert.equal(await fresh.getAttribute("html", "lang"), "ms", "account language follows to a new device (no cookie)");
});

test("security headers", async () => {
  const r = await fresh.request.get(server.base + "/");
  const h = r.headers();
  for (const name of ["x-frame-options", "referrer-policy", "permissions-policy", "x-content-type-options"]) assert.ok(h[name], `${name} set`);
  assert.equal(h["x-powered-by"], undefined, "x-powered-by hidden");
});

test("health endpoint and S3 media storage", async () => {
  const h = await fresh.request.get(server.base + "/api/health");
  const hj = await h.json();
  assert.equal(h.status(), 200);
  assert.equal(hj.ok, true);
  assert.equal(hj.database, true);
  assert.equal(hj.storage, true, "S3 storage reachable");

  const k = await b.page(server.base);
  await k.go("/login"); await k.fill("#username", "kurator"); await k.fill("#password", "kisah123");
  await Promise.all([k.waitForURL(server.base + "/"), k.press("#password", "Enter")]);
  const up = await k.request.post(server.base + "/api/admin/assets", { multipart: { type: "sticker", file: { name: "s.png", mimeType: "image/png", buffer: readFileSync(fixture("sticker-good.png")) } } });
  const uj = await up.json();
  assert.equal(up.status(), 200);
  const key = uj.key ?? uj.asset?.key;
  assert.match(key ?? "", /^[a-f0-9]{64}\.webp$/, "upload returns a storage key");
  const m = await k.request.get(server.base + "/media/" + key);
  const body = await m.body();
  assert.equal(m.status(), 200, "served back from storage");
  assert.equal(m.headers()["content-type"], "image/webp");
  assert.ok(body.length > 0);
  assert.equal(body.length, s3.store.get(`/kisah/media/${key}`)?.length, "same bytes as stored in the bucket");
  assert.ok(s3.calls.includes(`PUT /kisah/media/${key}`), `S3 PUT in ${s3.calls}`);
  assert.ok(s3.calls.includes(`GET /kisah/media/${key}`), `S3 GET in ${s3.calls}`);
  assert.deepEqual(b.errors, []);
});
