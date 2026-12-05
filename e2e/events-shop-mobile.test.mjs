// Signed-in member tour of the newer features: world scores, stickers, the sponsored event
// (claim, equip, logging bonus), Rewind + share card, advertiser inquiry, the events time
// machine, and the public Rewind on a phone.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { openBrowser, startServer } from "./harness.mjs";

const { devices } = createRequire(import.meta.url)("playwright");

let server, b, p;
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

before(async () => {
  server = await startServer();
  b = await openBrowser();
  p = await b.page(server.base, { viewport: { width: 1280, height: 900 }, acceptDownloads: true });
});
after(async () => { await b?.close(); await server?.stop(); });

test("sign in; home shows the live event banner", async () => {
  await p.login("aisyah");
  assert.equal(new URL(p.url()).pathname, "/");
  await p.waitForLoadState("networkidle");
  assert.ok((await p.locator("text=Orbit of the Hornbill").count()) > 0, "event banner present");
});

test("report a world score: wrong host rejected, right host accepted", async () => {
  await p.go("/film/parasite-2019");
  await p.locator("summary:has-text('Report it')").click();
  const form = p.locator("form:has(select[name=platform])");
  await form.locator("select[name=platform]").selectOption("watcha");
  await form.locator("input[name=value]").fill("4.4");
  await form.locator("input[name=url]").fill("https://letterboxd.com/film/parasite-2019/");
  await form.locator("button:has-text('Report')").click();
  await p.waitForSelector("text=Add a link to the title's page on Watcha Pedia");

  await form.locator("input[name=url]").fill("https://pedia.watcha.com/en-US/contents/m5ZlmEb");
  await form.locator("button:has-text('Report')").click();
  await p.waitForSelector("text=Thanks! Your report is in.");
  await p.waitForLoadState("networkidle");
  const panel = p.locator("section:has-text('Scores around the world')");
  assert.ok((await panel.locator("text=4.4★").count()) > 0, "watcha row shows 4.4★");
  assert.match((await panel.locator(".text-4xl").innerText()).trim(), /^\d+(\.\d+)?$/, "world score is a number");
});

test("add a sticker to a review; mine is highlighted", async () => {
  await p.go("/review/3");
  await p.click("button:has-text('Add sticker')");
  await p.click("button[title='Masterpiece']");
  await p.waitForTimeout(1200);
  assert.ok((await p.locator("button.border-saffron[title^='Masterpiece']").count()) > 0, "my sticker highlighted");
});

test("event: claim two free items and buy the frame", async () => {
  await p.go("/events/orbit-of-the-hornbill");
  for (const name of ["To the Moon", "Hornbill Orbit"]) {
    await p.locator(".card", { hasText: name }).locator("button:has-text('Claim free')").click();
    await p.waitForTimeout(1200);
  }
  await p.locator(".card", { hasText: "Hornbill Halo" }).locator("button:has-text('150')").click();
  await p.waitForTimeout(1200);
  assert.equal(await p.locator("text=✓ Claimed").count(), 3, "three items claimed");
  const owned = server.sql("SELECT item_id FROM inventory i JOIN users u ON u.id = i.user_id WHERE u.username = 'aisyah' AND item_id IN ('st_hornbill', 'th_hornbill', 'fr_hornbill')");
  assert.equal(owned.length, 3);
});

test("equip the event theme and frame", async () => {
  await p.go("/studio");
  await p.click("button:has-text('🎨 App theme')");
  await p.click("button:has-text('Hornbill Orbit')");
  await p.click("button:has-text('💫 Decoration')");
  await p.click("button:has-text('Hornbill Halo')");
  await p.click("button:has-text('Save profile')");
  await p.waitForSelector("text=Profile saved!");
  await p.go("/u/aisyah");
  assert.equal(await p.evaluate(() => document.body.dataset.theme), "hornbill");
  assert.equal(server.sql("SELECT frame_item FROM users WHERE username = 'aisyah'")[0].frame_item, "fr_hornbill");
});

test("logging a Malaysian title earns the event bonus", async () => {
  await p.go("/film/polis-evo-2015");
  await p.click("button[aria-label='4 stars']");
  await Promise.all([p.waitForURL("**/film/polis-evo-2015?logged=1"), p.click("button:has-text('Log film')")]);
  await p.toast("Orbit of the Hornbill bonus");
  assert.match((await p.locator(".toast-in").allInnerTexts()).join(" | "), /\+15 KP[\s\S]*Orbit of the Hornbill bonus: Polis Evo/);
  const ledger = server.sql("SELECT delta FROM points_ledger l JOIN users u ON u.id = l.user_id WHERE u.username = 'aisyah' AND reason = 'event' AND ref LIKE 'orbit-of-the-hornbill@%'");
  assert.deepEqual(ledger.map((r) => r.delta), [15]);
});

test("rewind: step through the story and download the share card", async () => {
  await p.go("/rewind");
  assert.match(new URL(p.url()).pathname, /^\/rewind\/aisyah\/\d{4}$/);
  for (let i = 0; i < 9; i++) { await p.keyboard.press("ArrowRight"); await p.waitForTimeout(700); }
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("button:has-text('Download share card')")]);
  assert.match(dl.suggestedFilename(), /\.png$/);
});

test("advertise: send an inquiry", async () => {
  await p.go("/advertise");
  await p.fill("#company", "Demo Pictures");
  await p.fill("#contact_name", "Test");
  await p.fill("#email", "test@example.com");
  await p.fill("#title", "Demo Film");
  await p.locator("label.chip", { hasText: "Malaysia" }).locator("input").check();
  await p.click("button:has-text('Send inquiry')");
  await p.waitForSelector("text=Terima kasih");
  assert.ok((await p.locator("text=Terima kasih").count()) > 0);
});

test("events time machine, kedai and achievements render", async () => {
  await p.go("/events?preview=2026-05-04");
  const live = await p.locator("section", { hasText: "Live on that day" }).locator("a").allInnerTexts();
  assert.ok(live.some((t) => t.includes("Space Opera Day")), `Space Opera Day live on May 4 (got ${JSON.stringify(live)})`);
  assert.equal((await p.go("/kedai")).status(), 200);
  await p.go("/achievements");
  assert.match((await p.locator("main .card .font-display.text-3xl").innerText()).replace(/\s/g, ""), /^\d+\/\d+$/);
});

test("public rewind and home fit a phone screen", async () => {
  const mp = await b.page(server.base, { ...devices["iPhone 13"] });
  await mp.go("/rewind/camille/2026");
  for (let i = 0; i < 3; i++) { await mp.tap("button[aria-label='Next']"); await mp.waitForTimeout(600); }
  assert.equal(await overflow(mp), 0, "no horizontal overflow on mobile rewind");
  await mp.go("/");
  assert.equal(await overflow(mp), 0, "no horizontal overflow on mobile home");
  assert.deepEqual(b.errors, []);
});
