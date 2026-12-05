// Sign-up onboarding (genres → films → people), "For you" and "More like this"
// recommendations, and anti-spam rules for new accounts' comments.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b, r;
const path = (p) => new URL(p.url()).pathname;

before(async () => { server = await startServer(); b = await openBrowser(); r = await b.page(server.base); });
after(async () => { await b?.close(); await server?.stop(); });

test("sign-up leads through onboarding to personalised picks on home", async () => {
  await r.go("/register");
  await r.fill("#username", "rina");
  await r.fill("#email", "rina@example.net");
  await r.fill("#password", "teh-tarik-kurang-manis");
  await Promise.all([r.waitForURL(/\/welcome/), r.click("button:has-text('Create account')")]);
  assert.equal(path(r), "/welcome");

  await r.click("button[aria-pressed]:has-text('Horror')");
  await r.click("button[aria-pressed]:has-text('Drama')");
  await r.click("button:has-text('Next')");
  await r.waitForSelector("text=Pick films you love");
  const tiles = r.locator("main button[aria-pressed] .poster");
  for (let i = 0; i < 4; i++) { await tiles.nth(i).click(); await r.waitForSelector(`text=${i + 1} picked`); }

  await r.fill("input[aria-label='Search any title…']", "pengabdi");
  await r.waitForFunction(() => document.querySelectorAll("main button[aria-pressed] .poster").length > 0);
  assert.ok(await tiles.count() >= 1, "search inside onboarding finds a result");
  await tiles.first().click();
  await r.waitForSelector("text=5 picked");
  const rina = server.sql("SELECT id FROM users WHERE username = 'rina'")[0].id;

  await r.click("button:has-text('Next')");
  await r.waitForSelector("text=People with your taste");
  const people = r.locator(".card:has(button:has-text('Follow'))");
  assert.ok(await people.count() > 0, "people suggested");
  assert.ok((await people.first().innerText()).trim().length > 0);
  await r.locator("button:has-text('＋ Follow')").first().click();
  await r.waitForSelector("button:has-text('Following ✓')");
  assert.equal(server.sql("SELECT COUNT(*) n FROM follows WHERE follower_id = ?", rina)[0].n, 1);

  await Promise.all([r.waitForURL(server.base + "/"), r.click("button:has-text('Start exploring')")]);
  const forYou = r.locator("section:has(> div:text-is('For you'))");
  assert.ok(await forYou.locator(".poster").count() > 0, "home shows 'For you' picks");
  assert.ok((await forYou.locator(".text-muted").first().innerText()).trim().length > 0, "picks come with a reason");

  await r.go("/welcome");
  assert.equal(r.url(), server.base + "/", "onboarding doesn't come back");
});

test("film page shows 'More like this' with reasons", async () => {
  await r.go("/film/satans-slaves-2017");
  const sec = r.locator("section:has(h2:text-is('More like this'))");
  assert.ok(await sec.locator(".poster").count() > 0);
  const reasons = [...new Set((await sec.locator(".text-muted").allInnerTexts()).map((x) => x.trim()).filter(Boolean))];
  assert.ok(reasons.length > 0, "titles come with reasons");
});

test("anti-spam: no links from new accounts, no repeating the same comment", async () => {
  const rina = server.sql("SELECT id FROM users WHERE username = 'rina'")[0].id;
  const mine = () => server.sql("SELECT COUNT(*) n FROM comments WHERE user_id = ?", rina)[0].n;
  // Fresh page each time, so an error we see belongs to this attempt; posting clears the box.
  const say = async (text) => {
    await r.go("/review/1");
    await r.fill("textarea[name=body]", text);
    await r.click("button:has-text('Post')");
    await r.waitForFunction(() => { const t = document.getElementById("comment-body"); return t && (t.value === "" || t.form.querySelector("span.text-red-300")); });
    const err = r.locator("form span.text-red-300");
    return (await err.count()) ? (await err.last().innerText()).trim() : "(posted)";
  };
  assert.match(await say("Watch free at cheapmovies.xyz"), /^New accounts can share links after confirming their email/);
  assert.equal(mine(), 0);
  assert.equal(await say("Mantap, this one got me!"), "(posted)");
  assert.equal(await say("Mantap, this one got me!"), "(posted)");
  assert.equal(mine(), 2);
  assert.equal(await say("MANTAP this one got me"), "You've already posted that. Try saying something new!", "same comment a third time");
  assert.equal(mine(), 2);
  assert.deepEqual(b.errors, []);
});
