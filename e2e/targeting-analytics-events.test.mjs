// Market targeting, analytics and house events: a campaign targeted at MY + SG is only shown to
// viewers there, opt-out and bot beacons aren't counted, the sponsor report shows impressions and
// clicks, and staff create, retarget and pause a house event.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { day, fixture, openBrowser, startServer, today } from "./harness.mjs";

let server, b, studio, k, fan, cam, anon, sg;
let campaignPath, cid, ev;
const pathOf = (u) => new URL(u).pathname;
const has = async (p, sel) => (await p.locator(sel).count()) > 0;

before(async () => {
  server = await startServer();
  b = await openBrowser();
});
after(async () => { await b?.close(); await server?.stop(); });

test("partner must pick a market; campaign targeted at MY + SG gets scheduled", async () => {
  studio = await b.page(server.base);
  await studio.login("studio");
  await studio.go("/partner");
  await Promise.all([studio.waitForURL(/\/partner\/campaigns\/\d+/), studio.click("a:has-text('Pulau Hantu')")]);
  campaignPath = pathOf(studio.url());
  cid = campaignPath.match(/campaigns\/(\d+)/)[1];
  ev = `/events/cmp-${cid}`;
  await studio.fill("#cb-start", today());
  await studio.fill("#cb-end", day(7));
  for (const v of await studio.locator("input[name=markets]:checked").evaluateAll((els) => els.map((e) => e.value))) {
    await studio.uncheck(`input[name=markets][value=${v}]`);
  }
  await studio.click("button:has-text('Save brief')");
  await studio.waitForSelector("text=Pick at least one market");
  await studio.check("input[name=markets][value=MY]");
  await studio.check("input[name=markets][value=SG]");
  await studio.click("button:has-text('Save brief')");
  await studio.waitForSelector("text=Brief saved.");

  const itemPaths = [];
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
  await studio.go(campaignPath);
  await studio.check("input[name=licence]");
  await studio.check("input[name=disclosure]");
  await studio.click("button:has-text('Submit campaign for review')");
  await studio.waitForSelector("text=The team is reviewing it");

  k = await b.page(server.base);
  await k.login("kurator");
  for (const u of itemPaths) {
    await k.go(u.replace("/contribute/items/", "/admin/items/"));
    await k.click("button:has-text('Approve')");
    await k.toast("Marked approved");
  }
  await k.go(`/admin/campaigns/${cid}`);
  await k.click("button:has-text('Publish items & schedule')");
  await k.waitForSelector("text=Report · live");
});

test("only viewers in the target markets (and staff) see the campaign", async () => {
  fan = await b.page(server.base);
  await fan.login("aisyah");
  await fan.go("/events");
  await fan.waitForTimeout(1500);
  assert.equal(await has(fan, "a:has-text('Pulau Hantu')"), true, "aisyah (MY) sees it on /events");
  assert.equal(await has(fan, "text=🎯"), true, "targeted badge");
  await fan.go("/");
  await fan.waitForTimeout(1800); // banner on screen for at least 1s counts as an impression

  cam = await b.page(server.base);
  await cam.login("camille");
  await cam.go("/events");
  assert.equal(await has(cam, "a:has-text('Pulau Hantu')"), false, "camille (FR) doesn't see it");
  await cam.go(ev);
  assert.equal(await has(cam, "text=can't be claimed from your country"), true, "camille gets the not-here notice");
  assert.equal(await has(cam, "text=Not in your region"), true, "camille gets a disabled button");
  assert.equal(await cam.locator("button:has-text('Claim free')").count(), 0, "no claim buttons for camille");

  anon = await b.page(server.base);
  await anon.go("/events");
  assert.equal(await has(anon, "a:has-text('Pulau Hantu')"), false, "anonymous with no country doesn't see it");

  sg = await b.page(server.base, { extraHTTPHeaders: { "cf-ipcountry": "SG" } });
  await sg.go("/events");
  await sg.waitForTimeout(1500);
  assert.equal(await has(sg, "a:has-text('Pulau Hantu')"), true, "anonymous via CDN header SG sees it");
  await sg.go("/");
  await sg.waitForTimeout(1800);
  await Promise.all([sg.waitForURL(new RegExp(`cmp-${cid}`)), sg.locator(`a[href='/events/cmp-${cid}']`).first().click()]);
  await sg.waitForLoadState("networkidle");

  await k.go("/events");
  assert.equal(await has(k, "a:has-text('Pulau Hantu')"), true, "staff see everything");
});

test("a member in the market claims a drop", async () => {
  await fan.go(ev);
  await fan.locator("button:has-text('Claim free')").first().click();
  await fan.toast("added to your inventory");
  assert.equal(server.sql("SELECT COUNT(*) n FROM event_claims c JOIN users u ON u.id = c.user_id WHERE u.username = 'aisyah' AND c.event_id = ?", `cmp-${cid}`)[0].n, 1);
});

test("opted-out, bot and unknown-event beacons aren't counted", async () => {
  // Use a country nobody else browses from so the counts are deterministic.
  const thImpressions = () => server.sql("SELECT COALESCE(SUM(count),0) n FROM analytics_daily WHERE event_id = ? AND metric = 'impression' AND country = 'TH'", `cmp-${cid}`)[0].n;
  const body = JSON.stringify({ e: `cmp-${cid}`, m: "impression" });
  const json = { "content-type": "application/json" };
  const r1 = await anon.request.post(server.base + "/api/t", { data: body, headers: { ...json, DNT: "1", "cf-ipcountry": "TH" } });
  const r2 = await anon.request.post(server.base + "/api/t", { data: body, headers: { ...json, "user-agent": "Googlebot/2.1", "cf-ipcountry": "TH" } });
  const r3 = await anon.request.post(server.base + "/api/t", { data: '{"e":"nope","m":"impression"}', headers: json });
  assert.deepEqual([r1.status(), r2.status(), r3.status()], [204, 204, 204]);
  assert.equal(thImpressions(), 0, "DNT and bot beacons not recorded");
  assert.equal(server.sql("SELECT COUNT(*) n FROM analytics_daily WHERE event_id = 'nope'")[0].n, 0, "unknown event not recorded");
  // Control: the same beacon without DNT from a normal browser is counted.
  const r4 = await anon.request.post(server.base + "/api/t", { data: body, headers: { ...json, "cf-ipcountry": "TH" } });
  assert.equal(r4.status(), 204);
  assert.equal(thImpressions(), 1, "a normal beacon is recorded");
});

test("the sponsor report shows impressions, viewers, clicks and page views", async () => {
  await studio.go(campaignPath);
  const tile = async (label) => {
    const t = studio.locator(`div:has(> div:text-is("${label}"))`).first();
    return (await t.locator("> div").first().innerText()).trim();
  };
  const num = async (label) => Number((await tile(label)).replace(/[,%]/g, ""));
  const impressions = await num("Impressions");
  const viewers = await num("Daily viewers");
  const clicks = await num("Clicks");
  const ctr = await num("Click-through");
  const views = await num("Event page views");
  // Exact counts depend on timing (impressions need 1s on screen), so check plausible ranges.
  assert.ok(impressions >= 2, `impressions ${impressions}`); // aisyah + SG viewer (+ the TH control)
  assert.ok(viewers >= 2 && viewers <= impressions, `daily viewers ${viewers}`);
  assert.ok(clicks >= 1, `clicks ${clicks}`);
  assert.ok(ctr > 0 && ctr <= 100, `click-through ${ctr}`);
  assert.ok(views >= 1, `event page views ${views}`);
  await studio.close();
});

test("staff create a house event with a live date check and preview", async () => {
  await k.go("/admin/events");
  await Promise.all([k.waitForURL(/\/admin\/events\/new/), k.click("a:has-text('New event')")]);
  await k.fill("#he-name", "Pesta Seram Week");
  await k.fill("#he-icon", "👻");
  await k.fill("#he-tagline", "Horror week across the region");
  await k.click("label:has-text('One-off')");
  await k.fill("#he-start", day(5));
  await k.fill("#he-end", day(2));
  assert.equal(await has(k, "text=The end date is before the start date."), true, "bad dates flagged live");
  await k.fill("#he-start", today());
  await k.fill("#he-end", day(3));
  assert.equal(await has(k, "text=The end date is before the start date."), false, "flag clears once fixed");
  await k.fill("#he-points", "15");
  await k.locator("label.chip", { hasText: "Horror" }).locator("input").check();
  await k.check("input[name=markets][value=MY]");
  const preview = (await k.locator("main aside").innerText()).replace(/\n/g, " ");
  assert.match(preview, /Pesta Seram Week/);
  assert.match(preview, /Horror week across the region/);
  await Promise.all([k.waitForURL(/\/admin\/events\/he-pesta-seram-week\?saved=1/), k.click("button:has-text('Create event')")]);
});

test("the house event follows its markets and can go global and be paused", async () => {
  await fan.go("/events");
  assert.equal(await has(fan, "a:has-text('Pesta Seram Week')"), true, "aisyah (MY) sees the house event");
  await cam.go("/events");
  assert.equal(await has(cam, "a:has-text('Pesta Seram Week')"), false, "camille doesn't see the MY-only event");
  await fan.go("/film/tiger-stripes-2023");
  assert.equal(await has(fan, "text=log this for +15 bonus KP"), true, "bonus on a horror film");

  await k.go("/admin/events/he-pesta-seram-week");
  await k.uncheck("input[name=markets][value=MY]");
  await Promise.all([k.waitForURL(/saved=1/), k.click("button:has-text('Save event')")]);
  await cam.go("/events");
  assert.equal(await has(cam, "a:has-text('Pesta Seram Week')"), true, "camille sees it once global");

  await k.go("/admin/events/he-pesta-seram-week");
  await k.uncheck("input[name=enabled]");
  await Promise.all([k.waitForURL(/saved=1/), k.click("button:has-text('Save event')")]);
  await cam.go("/events");
  assert.equal(await has(cam, "a:has-text('Pesta Seram Week')"), false, "hidden after pausing");
  await k.go("/admin/events");
  assert.equal(await has(k, "div.font-bold:has-text('Pesta Seram Week') .chip:text-is('paused')"), true, "admin list shows it paused");
  assert.deepEqual(b.errors, []);
});
