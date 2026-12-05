// Partner launch campaigns: ticket bonus at partner cinemas, "notify me" release reminders,
// the scheduled-jobs runner and the cron endpoint.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { day, fixture, openBrowser, startServer } from "./harness.mjs";

let server, b;
before(async () => { server = await startServer({ env: { CRON_SECRET: "test-cron-secret" } }); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

const toastText = async (p, text) => (await (await p.toast(text)).innerText()).replace(/\n/g, " ");
let studio, k, fan, campaignPath, cid, itemName;

test("partner brief linked to a catalogue title; staff schedules with a ticket bonus", async () => {
  studio = await b.page(server.base); await studio.login("studio");
  await studio.go("/partner");
  await Promise.all([studio.waitForURL(/\/partner\/campaigns\/\d+/), studio.click("main a:has-text('Pulau Hantu')")]);
  campaignPath = new URL(studio.url()).pathname; cid = campaignPath.match(/campaigns\/(\d+)/)[1];
  await studio.fill("#cb-start", day(0)); await studio.fill("#cb-end", day(14)); await studio.fill("#cb-release", day(10));
  await studio.fill("#cb-film", "not-a-real-title"); await studio.click("button:has-text('Save brief')"); await studio.waitForSelector("text=isn't on KisahKisah yet");
  await studio.fill("#cb-film", "tiger-stripes-2023"); await studio.click("button:has-text('Save brief')"); await studio.waitForSelector("text=Brief saved.");
  const itemPaths = [];
  for (let i = 0; i < 4; i++) {
    await studio.go(campaignPath);
    await Promise.all([studio.waitForURL(/\/contribute\/items\/ci_/), studio.locator("button:has-text('Start')").first().click()]);
    await studio.waitForLoadState("networkidle"); itemPaths.push(new URL(studio.url()).pathname);
    await studio.setInputFiles("input[aria-label='Upload artwork']", fixture("sticker-good.png")); await studio.toast("Upload passed the checks");
    await studio.fill("#ie-desc", `Pulau Hantu sticker ${i + 1}.`); await studio.click("button:has-text('Submit for review')"); await studio.toast("Submitted for review");
  }
  await studio.go(campaignPath);
  await studio.check("input[name=licence]"); await studio.check("input[name=disclosure]");
  await studio.click("button:has-text('Submit campaign for review')"); await studio.waitForSelector("text=The team is reviewing it");

  k = await b.page(server.base); await k.login("kurator");
  for (const u of itemPaths) { await k.go(u.replace("/contribute/items/", "/admin/items/")); await k.click("button:has-text('Approve')"); await k.toast("Marked approved"); }
  await k.go(`/admin/campaigns/${cid}`);
  await k.click("button:has-text('Publish items & schedule')"); await k.waitForSelector("text=Report · live");
  await k.fill("#tb-pct", "50"); await k.selectOption("#tb-item", { index: 2 });
  await k.click("button:has-text('Save ticket bonus')"); await k.waitForSelector("text=on partner-cinema tickets");
  itemName = (await k.locator("#tb-item option:checked").innerText()).trim();
  assert.match(itemName, /^Pulau Hantu: /, "a campaign item is the ticket bonus");
});

test("fans: ticket-bonus box, notify me, market gating, film page link", async () => {
  fan = await b.page(server.base); await fan.login("aisyah");
  await fan.go(`/events/cmp-${cid}`);
  assert.ok((await fan.locator("text=See it at a partner cinema").count()) > 0, "ticket-bonus box on event page");
  assert.equal(await fan.locator("button:has-text('Claim free')").count(), 3, "free drops listed");
  assert.ok((await fan.locator("text=ticket holders only").count()) > 0, "ticket-only label");
  await fan.click("button:has-text('Notify me on')"); await fan.waitForSelector("button:has-text('Reminder set')");
  assert.ok((await fan.locator("text=1 waiting").count()) > 0, "1 waiting shown");

  const cam = await b.page(server.base); await cam.login("camille"); await cam.go(`/events/cmp-${cid}`);
  assert.equal(await cam.locator("button:has-text('Notify me')").count(), 0, "camille (FR, outside markets) sees no notify button");
  const anon = await b.page(server.base); await anon.go("/film/tiger-stripes-2023");
  assert.ok((await anon.locator("text=launch: partner-cinema tickets earn +50% KP").count()) > 0, "film page shows launch bonus link");
});

test("ticket at a partner cinema earns the bonus and the item", async () => {
  await fan.go("/cinemas");
  const demo = fan.locator("form:has(button:has-text('Buy ticket'))");
  await demo.locator("select[name=chain]").selectOption("LPD");
  const val = await demo.locator("select[name=film_id] option", { hasText: "Tiger Stripes" }).first().getAttribute("value");
  await demo.locator("select[name=film_id]").selectOption(val);
  await demo.locator("input[name=amount]").fill("20"); await demo.locator("button:has-text('Buy ticket')").click();
  await fan.waitForSelector("text=Your e-ticket code");
  await fan.locator("div:has(> div:text-is('Your e-ticket code')) button:has-text('Claim points')").click();
  const redeemed = await toastText(fan, "Ticket claimed");
  assert.match(redeemed, /\+60 KP/, "base ticket KP");
  assert.ok(redeemed.includes(`Pulau Hantu bonus +30 KP and ${itemName}`), `+50% launch bonus and the item: ${redeemed}`);
  const inv = server.sql("SELECT COUNT(*) n FROM inventory i JOIN users u ON u.id = i.user_id WHERE u.username = 'aisyah' AND i.source = 'campaign-ticket'")[0].n;
  assert.equal(inv, 1, "ticket-bonus item in aisyah's inventory");

  await studio.go(campaignPath);
  const tiles = (await studio.locator("div.rounded-xl.bg-black\\/20.p-3.text-center").allInnerTexts()).map((t) => t.replace(/\n/g, " "));
  for (const t of ["1 🔔 Notify-me sign-ups", "1 🎟️ Bonus tickets", "30 Bonus KP paid", "1 Ticket items given"]) assert.ok(tiles.includes(t), `report tile "${t}" in ${JSON.stringify(tiles)}`);
});

test("release day: reminders sent once, by email and in-app", async () => {
  server.sql("UPDATE campaigns SET release_date = ? WHERE id = ?", day(0), Number(cid));
  await k.go("/admin"); await k.click("button:has-text('Run now')");
  const first = await toastText(k, "Jobs ran");
  await k.go("/admin"); await k.click("button:has-text('Run now')");
  const second = await toastText(k, "Jobs ran");
  assert.match(first, /reminders: 1 sent, 1 emailed/);
  assert.match(second, /reminders: 0 sent, 0 emailed/, "second run is idempotent");
  // The same run may also send aisyah her weekly digest, so look for the reminder by subject.
  const mails = server.sql("SELECT subject, body FROM outbox WHERE to_addr = 'aisyah@example.com' AND subject LIKE 'Out today:%'");
  assert.deepEqual(mails.map((m) => m.subject), ["Out today: Pulau Hantu"]);
  assert.match(mails[0].body, /\/unsubscribe\?u=\d+&k=reminders&s=/, "reminder carries a one-click unsubscribe link");
  const notes = server.sql("SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'aisyah' AND n.kind = 'reminder'");
  assert.deepEqual(notes.map((n) => n.title), ["Out today: Pulau Hantu"]);
  await fan.go(`/events/cmp-${cid}`);
  assert.equal(await fan.locator("button:has-text('Notify me')").count(), 0, "notify button gone after release");
});

test("upcoming film reminder toggles on and off", async () => {
  server.sql("UPDATE films SET release_date = ? WHERE slug = 'exhuma-2024'", day(30));
  await fan.go("/film/exhuma-2024"); await fan.click("button:has-text('Notify me on')"); await fan.waitForSelector("button:has-text('Reminder set')");
  await fan.click("button:has-text('Reminder set')"); await fan.waitForSelector("button:has-text('Notify me on')");
  assert.equal(await fan.locator("button:has-text('Reminder set')").count(), 0);
});

test("cron endpoint needs the secret", async () => {
  const c1 = await fan.request.post(server.base + "/api/cron");
  const c2 = await fan.request.post(server.base + "/api/cron", { headers: { authorization: "Bearer wrong" } });
  const c3 = await fan.request.post(server.base + "/api/cron", { headers: { authorization: "Bearer test-cron-secret" } });
  assert.equal(c1.status(), 401, "no auth");
  assert.equal(c2.status(), 401, "wrong secret");
  assert.equal(c3.status(), 200, "right secret");
  const j = await c3.json();
  assert.equal(j.ok, true);
  assert.deepEqual(Object.keys(j.ran).sort(), ["cleanup", "digest", "reminders"]);
  assert.equal(j.ran.reminders, "0 sent, 0 emailed");
  assert.deepEqual(b.errors, []);
});
