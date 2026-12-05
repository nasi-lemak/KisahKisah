// With REQUIRE_STAFF_2FA=1, staff who haven't set up two-step sign-in are sent to Settings.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b;
before(async () => { server = await startServer({ env: { REQUIRE_STAFF_2FA: "1" } }); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

test("staff without two-step sign-in opening /admin are sent to set it up", async () => {
  const p = await b.page(server.base);
  await p.login("kurator");
  assert.equal(new URL(p.url()).pathname, "/");
  await p.go("/admin");
  const u = new URL(p.url());
  assert.equal(u.pathname + u.search + u.hash, "/settings?need2fa=1#two-step");
  assert.equal(await p.locator("text=Turn on two-step sign-in to use the admin").count(), 1);
  assert.equal(await p.locator("summary:has-text('Turn off')").count(), 0);
  assert.deepEqual(b.errors, []);
});
