// Partner campaigns: the fan quiz, the order form / e-signature / invoices, and staff confirming
// moving festival dates.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { day, fixture, openBrowser, startServer } from "./harness.mjs";

let server, b;
before(async () => { server = await startServer(); b = await openBrowser(); });
after(async () => { await b?.close(); await server?.stop(); });

let studio, k, fan, campaignPath, cid, qnum, invs;
const itemPaths = [];

test("partner brief and quiz; quiz locks once the campaign is submitted", async () => {
  studio = await b.page(server.base); await studio.login("studio");
  await studio.go("/partner");
  await Promise.all([studio.waitForURL(/\/partner\/campaigns\/\d+/), studio.click("main a:has-text('Pulau Hantu')")]);
  campaignPath = new URL(studio.url()).pathname; cid = campaignPath.match(/campaigns\/(\d+)/)[1];
  await studio.fill("#cb-start", day(0)); await studio.fill("#cb-end", day(14));
  await studio.click("button:has-text('Save brief')"); await studio.waitForSelector("text=Brief saved.");
  const qf = (sel) => studio.locator("form:has(button:has-text('Add question'))").locator(sel);
  await qf("input[name=question]").fill("Why?"); await qf("input[name=option0]").fill("A"); await qf("input[name=option1]").fill("B");
  await qf("button:has-text('Add question')").click(); await studio.waitForSelector("text=Write a question");
  await qf("input[name=question]").fill("Which island do the friends visit?");
  await qf("input[name=option0]").fill("Pulau Tioman"); await qf("input[name=option1]").fill("Pulau Hantu"); await qf("input[name=option2]").fill("Pulau Pinang");
  await qf("input[name=answer][value='1']").check(); await qf("input[name=explanation]").fill("The title gives it away!");
  await qf("button:has-text('Add question')").click();
  await studio.waitForSelector("text=Question 2");
  await qf("input[name=question]").fill("Who refuses to stay the night?");
  await qf("input[name=option0]").fill("The boatman"); await qf("input[name=option1]").fill("The cook");
  await qf("input[name=answer][value='0']").check();
  await qf("button:has-text('Add question')").click(); await studio.waitForSelector("text=Question 3");
  assert.equal(server.sql("SELECT COUNT(*) n FROM campaign_quiz WHERE campaign_id = ?", Number(cid))[0].n, 2, "quiz questions saved (short one rejected)");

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
  assert.equal(await studio.locator("button:has-text('Add question')").count(), 0, "partner quiz locked after submit");
});

test("staff order form: lines, discount and tax; sent for signature", async () => {
  k = await b.page(server.base); await k.login("kurator");
  await k.go(`/admin/campaigns/${cid}`);
  await k.click("button:has-text('Create order from the package')"); await k.waitForSelector("text=Send for signature");
  await k.fill("input[aria-label='Line 2 description']", "Extra market: Indonesia"); await k.fill("input[aria-label='Line 2 unit price']", "1,500");
  await k.fill("#o-disc", "500"); await k.fill("#o-tax", "8"); await k.fill("#o-taxl", "SST 8%");
  await k.click("button:has-text('Save order')"); await k.waitForSelector("text=Saved.");
  await k.click("button:has-text('Send for signature')"); await k.waitForSelector("text=Waiting for signature");
  const total = (await k.locator("span.font-display.text-lg").first().innerText()).trim();
  // trailer 3,000 + 1,500 − 500, +8% = 4,320
  assert.equal(total, "US$4,320.00");
  qnum = server.sql("SELECT number FROM orders WHERE campaign_id = ?", Number(cid))[0]?.number;
  assert.match(qnum ?? "", /^KK-Q-\d{4}-\d{4}$/, "order number assigned");
});

test("partner signs (billing details first), staff invoices and marks paid", async () => {
  await studio.go(campaignPath);
  await studio.fill("#sig-name", "Siti Rahman"); await studio.fill("#sig-title", "Marketing Director"); await studio.check("input[name=agree]");
  await studio.click("button:has-text('Accept and sign')"); await studio.waitForSelector("text=Add your billing details first");
  await studio.fill("#b-name", "Kenyalang Pictures Sdn. Bhd."); await studio.fill("#b-addr", "Jalan Demo 1\nKuching, Sarawak"); await studio.fill("#b-tax", "W10-1808-31000000");
  await studio.click("button:has-text('Save billing details')"); await studio.waitForSelector("text=Billing details saved.");
  assert.equal(await studio.inputValue("#sig-name"), "Siti Rahman", "signature name kept after saving billing");
  assert.equal(await studio.isChecked("input[name=agree]"), true, "agree box kept after saving billing");
  await studio.click("button:has-text('Accept and sign')"); await studio.waitForSelector("text=Signed by Siti Rahman");

  await k.go(`/admin/campaigns/${cid}`);
  assert.ok((await k.locator("text=Signed by Siti Rahman (Marketing Director)").count()) > 0, "staff sees the signature");
  await k.click("button:has-text('Issue invoice')"); await k.waitForSelector("text=Issued KK-INV");
  await k.fill("#inv-label", "Balance on launch"); await k.fill("#inv-pct", "80"); await k.click("button:has-text('Issue invoice')"); await k.waitForSelector("text=Issued KK-INV");
  invs = server.sql("SELECT number, amount FROM invoices ORDER BY id");
  assert.equal(invs.length, 2);
  for (const i of invs) assert.match(i.number, /^KK-INV-\d{4}-\d{4}$/);
  // the 50% deposit, then the "80%" balance capped at what is left
  assert.deepEqual(invs.map((i) => i.amount), [216000, 216000]);
  assert.equal(invs.reduce((a, i) => a + i.amount, 0), 432000, "invoices add up to the order total");
  await k.go(`/admin/campaigns/${cid}`);
  assert.equal(await k.locator("button:has-text('Issue invoice')").count(), 0, "nothing left to invoice");
  await k.fill(`input[aria-label='Payment reference for ${invs[0].number}']`, "MBB-778812");
  await k.locator(`div:has(> a:text-is('${invs[0].number}')) button:has-text('Mark paid')`).click(); await k.waitForLoadState("networkidle");
  for (let i = 0; i < 60 && server.sql("SELECT status FROM invoices WHERE number = ?", invs[0].number)[0].status !== "paid"; i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual({ ...server.sql("SELECT status, payment_ref FROM invoices WHERE number = ?", invs[0].number)[0] }, { status: "paid", payment_ref: "MBB-778812" });

  await studio.go(`/billing/${invs[0].number}`);
  assert.ok((await studio.locator("text=PAID").count()) > 0, "partner invoice shows PAID");
  assert.ok((await studio.locator("text=ref MBB-778812").count()) > 0, "partner invoice shows the payment reference");
  await studio.go(`/billing/${qnum}`);
  assert.ok((await studio.locator("text=Accepted electronically by").count()) > 0, "order shows the e-signature");
  fan = await b.page(server.base); await fan.login("aisyah");
  const r404 = await fan.goto(`${server.base}/billing/${qnum}`);
  assert.equal(r404.status(), 404, "another member cannot open the order");
});

test("fans play the quiz once; points and report", async () => {
  for (const u of itemPaths) { await k.go(u.replace("/contribute/items/", "/admin/items/")); await k.click("button:has-text('Approve')"); await k.toast("Marked approved"); }
  await k.go(`/admin/campaigns/${cid}`);
  await k.click("button:has-text('Publish items & schedule')"); await k.waitForSelector("text=Report · live");
  await fan.go(`/events/cmp-${cid}`);
  await fan.click("button:has-text('Pulau Hantu')"); // q1 correct
  await fan.click("button:has-text('The cook')");    // q2 wrong
  await fan.click("button:has-text('See my score')"); await fan.waitForSelector("text=1/2");
  const result = await fan.locator("p.font-display").first().innerText();
  assert.match(result, /^1\/2 · \+10 KP/);
  assert.ok((await fan.locator("text=The title gives it away!").count()) > 0, "explanation shown");
  await fan.go(`/events/cmp-${cid}`);
  assert.ok((await fan.locator("text=One play per fan").count()) > 0, "replay blocked");
  const ledger = server.sql("SELECT delta, label FROM points_ledger p JOIN users u ON u.id = p.user_id WHERE u.username = 'aisyah' AND p.reason = 'quiz'");
  assert.deepEqual(ledger.map((l) => ({ ...l })), [{ delta: 10, label: "Pulau Hantu Kuiz: 1/2" }]);
  await studio.go(campaignPath);
  const report = (await studio.locator("div:has(> b:text-is('❓ Kuiz'))").innerText()).replace(/\n/g, " ");
  assert.match(report, /1 plays\s*50% average\s*0 perfect scores\s*10 KP paid/, report);
});

test("staff confirms a moving festival date", async () => {
  const y = new Date().getUTCFullYear() + 1;
  await k.go("/admin/events");
  const row = k.locator(`form:has(input[aria-label='diwali ${y} start date'])`);
  await row.locator("input[type=date]").fill(`${y}-11-05`); await row.locator("input[name=note]").fill("Gazetted public holiday");
  await row.locator("button:has-text('Confirm')").click(); await k.waitForSelector(`text=Deepavali ${y}: ${y}-11-05`);
  await fan.go(`/events/diwali?preview=${y}-10-01`);
  assert.ok((await fan.locator(`text=Next: 5 November ${y}`).count()) > 0, "event page shows the confirmed date");
  assert.equal(await fan.locator("text=(date approximate)").count(), 0, "no approximate label");
  await fan.go(`/events?preview=${y}-11-06`);
  assert.ok((await fan.locator("section:has(h2:text-is('Live on that day')) a:has-text('Deepavali')").count()) > 0, "live on the confirmed date");
  assert.deepEqual(b.errors, []);
});
