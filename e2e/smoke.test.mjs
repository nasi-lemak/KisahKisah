// A quick check that the harness works: server boots, pages render, sign-in works.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b;
before(async () => { server = await startServer(); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

test("home, films and a film page render; demo sign-in works", async () => {
  const p = await b.page(server.base);
  for (const u of ["/", "/films", "/film/ola-bola-2016", "/events", "/kedai"]) assert.equal((await p.go(u)).status(), 200, u);
  await p.login("aisyah");
  await p.go("/settings");
  assert.match(await p.locator("h1").innerText(), /Settings/);
  assert.deepEqual(b.errors, []);
});

test("health and structured endpoints", async () => {
  const h = await (await fetch(server.base + "/api/health")).json();
  assert.equal(h.ok, true);
  assert.equal((await fetch(server.base + "/robots.txt")).status, 200);
  assert.match(await (await fetch(server.base + "/sitemap.xml")).text(), /<sitemapindex/);
  assert.equal(server.sql("SELECT COUNT(*) n FROM users WHERE username = 'aisyah'")[0].n, 1);
});
