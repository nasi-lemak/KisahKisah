// Partner and artist portals: a studio fills its campaign with stickers and submits it, staff review
// and schedule it, fans claim from the sponsored event; an artist claims a brief and gets paid;
// an inquiry turns into a partner invite; and the portals refuse people who don't belong.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { day, fixture, openBrowser, startServer, today } from "./harness.mjs";

let server, b, studio, k, fan, nadia, cam;
let campaignPath, cid;
const itemPaths = [];
const adminItem = (u) => u.replace("/contribute/items/", "/admin/items/");
const pathOf = (u) => new URL(u).pathname;

before(async () => {
  server = await startServer();
  b = await openBrowser();
});
after(async () => { await b?.close(); await server?.stop(); });

test("partner fills the campaign brief and submits four stickers", async () => {
  studio = await b.page(server.base);
  await studio.login("studio");
  await studio.go("/partner");
  await Promise.all([studio.waitForURL(/\/partner\/campaigns\/\d+/), studio.click("a:has-text('Pulau Hantu')")]);
  campaignPath = pathOf(studio.url());
  cid = campaignPath.match(/campaigns\/(\d+)/)[1];
  await studio.fill("#cb-start", today());
  await studio.fill("#cb-end", day(7));
  await studio.click("button:has-text('Save brief')");
  await studio.waitForSelector("text=Brief saved.");

  for (let i = 0; i < 4; i++) {
    await studio.go(campaignPath);
    await Promise.all([studio.waitForURL(/\/contribute\/items\/ci_/), studio.locator("button:has-text('Start')").first().click()]);
    await studio.waitForLoadState("networkidle");
    itemPaths.push(pathOf(studio.url()));
    await studio.setInputFiles("input[aria-label='Upload artwork']", fixture("sticker-good.png"));
    await studio.toast("Upload passed the checks");
    await studio.fill("#ie-desc", `Pulau Hantu sticker number ${i + 1}.`);
    await studio.click("button:has-text('Submit for review')");
    await studio.toast("Submitted for review");
  }
  assert.equal(new Set(itemPaths).size, 4, "four distinct items");
  assert.equal(await studio.locator("#ie-price").count(), 0, "price field hidden for partners");
  assert.equal(await studio.locator("#ie-rarity").count(), 0, "rarity field hidden for partners");

  await studio.go(campaignPath);
  await studio.check("input[name=licence]");
  await studio.check("input[name=disclosure]");
  await studio.click("button:has-text('Submit campaign for review')");
  await studio.waitForSelector("text=The team is reviewing it");
});

test("staff request changes, the partner resubmits, staff approve and schedule", async () => {
  k = await b.page(server.base);
  await k.login("kurator");
  await k.go(adminItem(itemPaths[0]));
  await k.fill("input[aria-label='Change request note']", "Make the outline thicker please.");
  await k.click("button:has-text('Request changes')");
  await k.toast("Marked draft");

  await studio.go(itemPaths[0]);
  assert.ok(await studio.locator("text=Make the outline thicker please.").count() >= 1, "partner sees the feedback");
  await studio.click("button:has-text('Submit for review')");
  await studio.toast("Submitted for review");

  for (const u of itemPaths) {
    await k.go(adminItem(u));
    await k.click("button:has-text('Approve')");
    await k.toast("Marked approved");
  }
  await k.go("/admin/campaigns");
  await Promise.all([k.waitForURL(/\/admin\/campaigns\/\d+/), k.click("a:has-text('Pulau Hantu')")]);
  await k.click("button:has-text('Publish items & schedule')");
  await k.waitForSelector("text=Report · live");
});

test("fans see the sponsored event and claim; the partner report counts it", async () => {
  fan = await b.page(server.base);
  await fan.login("aisyah");
  await fan.go("/events");
  assert.ok(await fan.locator("a:has-text('Pulau Hantu')").count() >= 1, "event is live");
  // The live-events strip sits in an <aside> right after the header.
  const banner = fan.locator("aside[aria-label='Live events'] a:has-text('Pulau Hantu')");
  assert.equal(await banner.count(), 1, "banner under the header");
  assert.match(await banner.innerText(), /Sponsored/i, "banner is marked sponsored");
  await fan.go(`/events/cmp-${cid}`);
  assert.ok(await fan.locator("text=Sponsored by Kenyalang Pictures (demo)").count() >= 1, "sponsor disclosure");
  await fan.locator("button:has-text('Claim free')").first().click();
  await fan.toast("added to your inventory");

  await studio.go(campaignPath);
  const claims = (await studio.locator("text=Items claimed").locator("xpath=..").innerText()).replace(/\n/g, " ");
  assert.equal(claims, "1 Items claimed");
});

test("an artist claims a brief, delivers two pieces and gets paid", async () => {
  nadia = await b.page(server.base);
  await nadia.login("nadia");
  await nadia.go("/artists/briefs");
  await Promise.all([
    nadia.waitForURL(/\/artists\/briefs\/\d+/),
    nadia.locator("article", { hasText: "Lunar New Year avatar decorations" }).locator("button:has-text('Claim')").click(),
  ]);
  const briefPath = pathOf(nadia.url());
  const artItems = [];
  for (let i = 0; i < 2; i++) {
    await nadia.go(briefPath);
    await Promise.all([nadia.waitForURL(/\/contribute\/items\/ci_/), nadia.click(`button:has-text('Start piece ${i + 1}')`)]);
    await nadia.waitForLoadState("networkidle");
    artItems.push(pathOf(nadia.url()));
    await nadia.setInputFiles("input[aria-label='Upload artwork']", fixture("deco.png"));
    await nadia.toast("Upload passed the checks");
    await nadia.fill("#ie-desc", "Lanterns circling for Lunar New Year.");
    await nadia.click("button:has-text('Submit for review')");
    await nadia.toast("Submitted for review");
  }
  assert.equal(await nadia.inputValue("#ie-artist"), "Nadia Rahman", "artist credit auto-filled");

  for (const u of artItems) {
    await k.go(adminItem(u));
    await k.click("button:has-text('Approve')");
    await k.toast("Marked approved");
  }
  await k.go("/admin/briefs");
  await k.click("button:has-text('Accept & queue payment')");
  await k.waitForLoadState("networkidle");
  await k.go("/admin/artists");
  await k.fill("input[aria-label='Transfer reference']", "WISE-123");
  await k.click("button:has-text('Mark paid')");
  await k.waitForSelector("text=Paid");

  await nadia.go("/artists");
  assert.ok(await nadia.locator("text=Paid").count() >= 1, "artist sees the payment");
  assert.ok(await nadia.locator("text=MYR 1,200").count() >= 1, "artist sees the amount");
});

test("an advertiser inquiry becomes a partner invite", async () => {
  cam = await b.page(server.base);
  await cam.login("camille");
  await cam.go("/advertise");
  await cam.fill("#company", "Lumière Films");
  await cam.fill("#contact_name", "Camille");
  await cam.fill("#email", "c@example.com");
  await cam.fill("#title", "Le Dernier Métro 2");
  await cam.locator("label.chip", { hasText: "France" }).locator("input").check();
  await cam.click("button:has-text('Send inquiry')");
  await cam.waitForSelector("text=Terima kasih");

  await k.go("/admin/inquiries");
  await Promise.all([k.waitForURL(/\/admin\/campaigns\/\d+/), k.locator("article", { hasText: "Le Dernier Métro 2" }).locator("button").click()]);
  const invite = (await k.locator("code").first().innerText()).trim();
  assert.match(invite, /^https?:\/\/[^/]+\/\S+/);
  await cam.go(invite.replace(/^https?:\/\/[^/]+/, ""));
  await Promise.all([cam.waitForURL(server.base + "/partner"), cam.click("button:has-text('Join the team')")]);
  assert.ok(await cam.locator("a:has-text('Le Dernier Métro 2')").count() >= 1, "camille sees her campaign");
});

test("portals refuse people who don't belong", async () => {
  const r1 = await fan.goto(server.base + itemPaths[1]);
  assert.equal(r1.status(), 404, "member opening a partner item");
  const r2 = await fan.request.post(server.base + "/api/admin/assets", {
    multipart: { type: "sticker", file: { name: "x.png", mimeType: "image/png", buffer: readFileSync(fixture("sticker-good.png")) } },
  });
  assert.equal(r2.status(), 403, "member upload");
  const r3 = await cam.goto(server.base + campaignPath);
  assert.equal(r3.status(), 404, "other partner opening the campaign");
  assert.deepEqual(b.errors, []);
});
