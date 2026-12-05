// Profile cosmetics: edit the sticker board, buy a bundle, equip a profile effect.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b, p;
const kp = async () => Number((await p.locator("header").innerText()).match(/([\d,]+)\s*KP/)?.[1].replace(/,/g, ""));

before(async () => {
  server = await startServer();
  b = await openBrowser();
  p = await b.page(server.base, { viewport: { width: 1280, height: 900 } });
  await p.login("aisyah");
});
after(async () => { await b?.close(); await server?.stop(); });

test("sticker board: add, drag, rotate and save a sticker", async () => {
  await p.go("/u/aisyah");
  const before = await p.locator(".sticker-board .board-item").count();
  await p.click("button:has-text('Edit board')");
  await p.locator("button[title='Masterpiece']").last().click();
  const item = p.locator(".sticker-board .board-item").last();
  const box = await item.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + 120, box.y + 30, { steps: 8 });
  await p.mouse.up();
  await p.click("button[title='Rotate right']");
  await p.click("button:has-text('Save board')");
  await p.waitForSelector("text=Sticker board saved");
  await p.reload();
  await p.waitForLoadState("networkidle");
  assert.equal(await p.locator(".sticker-board .board-item").count(), before + 1, "one more sticker on the board after reload");
  const rows = server.sql("SELECT item_id, rot FROM profile_stickers s JOIN users u ON u.id = s.user_id WHERE u.username = 'aisyah' ORDER BY s.id");
  assert.equal(rows.length, before + 1);
  assert.equal(rows.at(-1).item_id, "st_fire");
  assert.notEqual(rows.at(-1).rot, 0, "the new sticker was rotated");
});

test("kedai: buy the Kampung Days bundle", async () => {
  await p.go("/kedai");
  const kp0 = await kp();
  assert.ok(Number.isFinite(kp0), "header shows a KP balance");
  await p.locator("article", { hasText: "Kampung Days" }).locator("button:has-text('Get bundle')").click();
  await p.waitForSelector("text=Kampung Days unlocked");
  await p.waitForTimeout(800);
  assert.ok((await p.locator("article", { hasText: "Kampung Days" }).locator("text=You own this bundle").count()) > 0, "bundle owned");
  const kp1 = await kp();
  assert.ok(kp1 < kp0, `KP went down (${kp0} → ${kp1})`);
});

test("studio: equip the Kelip-Kelip profile effect", async () => {
  await p.go("/studio");
  await p.click("button:has-text('✨ Profile effect')");
  await p.click("button:has-text('Kelip-Kelip')");
  await p.click("button:has-text('Save profile')");
  await p.waitForSelector("text=Profile saved!");
  await p.go("/u/aisyah");
  assert.ok((await p.locator(".fx-profile .fx-dot").count()) > 0, "fireflies on the profile");
  assert.deepEqual(b.errors, []);
});
