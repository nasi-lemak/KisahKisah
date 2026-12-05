// Staff create shop items (sticker, avatar decoration, theme) with upload/contrast checks,
// publish them to the Kedai, a member buys and uses them, and retiring hides them from the shop.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fixture, openBrowser, startServer } from "./harness.mjs";

let server, b, aisyah, k, stickerUrl;
before(async () => {
  server = await startServer();
  b = await openBrowser();
  aisyah = await b.page(server.base);
  await aisyah.login("aisyah");
  k = await b.page(server.base);
  await k.login("kurator");
});
after(async () => { await b?.close(); await server?.stop(); });

const saveDraftApprovePublish = async () => {
  await Promise.all([k.waitForURL(/\/admin\/items\/ci_/), k.click("button:has-text('Save draft')")]);
  await k.waitForLoadState("networkidle");
  const url = k.url();
  await k.click("button:has-text('Approve')");
  await k.toast("Marked approved");
  await k.click("button:has-text('Publish')");
  await k.waitForSelector("text=Live in the Kedai!");
  return url;
};

test("members can't open the admin", async () => {
  await aisyah.go("/admin");
  assert.equal(new URL(aisyah.url()).pathname, "/", "member is sent home");
});

test("sticker: a bad upload is rejected, a good one passes and is published", async () => {
  await k.go("/admin/items/new");
  await k.click("button:has-text('🏷️ Sticker')");
  await k.setInputFiles("input[aria-label='Upload artwork']", fixture("sticker-bad.jpg"));
  await k.waitForSelector("text=Upload didn't pass the checks");
  const failures = await k.locator("li:has-text('❌') .font-semibold").allInnerTexts();
  assert.ok(failures.includes("File type") && failures.includes("Transparent background"), `bad sticker failures: ${failures}`);

  await k.setInputFiles("input[aria-label='Upload artwork']", fixture("sticker-good.png"));
  await k.waitForSelector("text=Upload passed the checks");
  await k.fill("#ie-name", "Smiley Kopi");
  await k.fill("#ie-desc", "A cheerful sticker for good reviews.");
  await k.fill("#ie-artist", "Nadia R.");
  await k.fill("#ie-price", "120");
  await k.selectOption("#ie-anim", "bounce");
  stickerUrl = await saveDraftApprovePublish();
  assert.match(stickerUrl, /\/admin\/items\/ci_/);
});

test("decoration: a solid image fails the avatar-hole check, a ring passes and is published", async () => {
  await k.go("/admin/items/new");
  await k.click("button:has-text('💫 Avatar decoration')");
  await k.setInputFiles("input[aria-label='Upload artwork']", fixture("deco-solid.png"));
  await k.waitForSelector("text=Upload didn't pass the checks");
  const hole = (await k.locator("li:has-text('Avatar hole')").innerText()).replace(/\n/g, " ");
  assert.match(hole, /^❌/);

  await k.setInputFiles("input[aria-label='Upload artwork']", fixture("deco.png"));
  await k.waitForSelector("text=Upload passed the checks");
  await k.fill("#ie-name", "Neon Reel");
  await k.fill("#ie-desc", "A spinning ring of neon film.");
  await k.selectOption("#ie-rarity", "epic");
  await k.fill("#ie-price", "400");
  await saveDraftApprovePublish();
});

test("theme: low text contrast fails and can't be approved", async () => {
  await k.go("/admin/items/new");
  await k.click("button:has-text('🎨 App theme')");
  await k.fill("#ie-name", "Low Contrast");
  await k.fill("#ie-desc", "Should not be publishable.");
  await k.fill("#ie-price", "100");
  await k.locator("input[aria-label='Text']").evaluate((el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "#22262e");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await k.waitForTimeout(300);
  const contrast = (await k.locator("li:has-text('Text on background')").innerText()).replace(/\n/g, " ");
  assert.match(contrast, /^❌ Text on background [\d.]+:1 \(needs 4\.5:1\)/);
  await Promise.all([k.waitForURL(/\/admin\/items\/ci_/), k.click("button:has-text('Save draft')")]);
  await k.waitForLoadState("networkidle");
  assert.equal(await k.locator("button:has-text('Approve')").isDisabled(), true);
});

test("a member buys the new items and uses them on their profile and a review", async () => {
  await aisyah.go("/kedai");
  const card = aisyah.locator(".shop-card", { hasText: "Smiley Kopi" });
  assert.equal(await card.count(), 1, "sticker in the Kedai");
  assert.equal(await card.locator("text=Art by Nadia R.").count(), 1, "artist credit on the card");
  await card.locator("button").click();
  await aisyah.waitForTimeout(1200);
  await aisyah.locator(".shop-card", { hasText: "Neon Reel" }).locator("button").click();
  await aisyah.waitForTimeout(1200);
  const owned = server.sql(
    "SELECT ci.name FROM inventory i JOIN users u ON u.id = i.user_id JOIN custom_items ci ON ci.id = i.item_id WHERE u.username = 'aisyah' ORDER BY ci.name",
  ).map((r) => r.name);
  assert.deepEqual(owned, ["Neon Reel", "Smiley Kopi"], "both items in aisyah's inventory");

  await aisyah.go("/u/aisyah");
  assert.equal(await aisyah.locator(".profile-card img[src^='/media/']").count(), 0, "no decoration on profile yet");
  await aisyah.go("/studio");
  await aisyah.click("button:has-text('💫 Decoration')");
  await aisyah.click("button:has-text('Neon Reel')");
  await aisyah.click("button:has-text('Save profile')");
  await aisyah.waitForSelector("text=Profile saved!");
  await aisyah.go("/u/aisyah");
  assert.ok(await aisyah.locator(".profile-card img[src^='/media/']").count() >= 1, "decoration overlay on profile");

  await aisyah.go("/review/2");
  const onReview = "button[title='Smiley Kopi (yours, click to remove)'] img[src^='/media/']";
  assert.equal(await aisyah.locator(onReview).count(), 0, "no custom sticker on the review yet");
  await aisyah.click("button:has-text('sticker')");
  await aisyah.click("button[title='Smiley Kopi']");
  await aisyah.waitForSelector(onReview);
  assert.equal(await aisyah.locator(onReview).count(), 1, "custom sticker on the review");
  assert.equal(server.sql("SELECT COUNT(*) n FROM review_stickers rs JOIN custom_items ci ON ci.id = rs.sticker_id WHERE rs.review_id = 2 AND ci.name = 'Smiley Kopi'")[0].n, 1);
});

test("retiring removes the item from the shop but owners keep it", async () => {
  await k.goto(stickerUrl);
  await k.waitForLoadState("networkidle");
  await k.click("button:has-text('Retire')");
  await k.waitForSelector("text=Marked retired");
  await aisyah.go("/kedai");
  assert.equal(await aisyah.locator(".shop-card", { hasText: "Smiley Kopi" }).count(), 0, "retired sticker gone from the Kedai");
  await aisyah.go("/review/2");
  assert.equal(await aisyah.locator("button[title='Smiley Kopi (yours, click to remove)'] img[src^='/media/']").count(), 1, "retired sticker still on the review");
  await k.go("/admin/items");
  assert.deepEqual(b.errors, []);
});
