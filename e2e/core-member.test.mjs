// A new member's first session: register, review with trivia, play games, shop + equip,
// cinema ticket redemption, membership linking and the client-side easter eggs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, startServer } from "./harness.mjs";

let server, b, p;
const uname = "tester" + Date.now().toString().slice(-6);

before(async () => {
  server = await startServer();
  b = await openBrowser();
  p = await b.page(server.base, { viewport: { width: 1280, height: 900 } });
});
after(async () => { await b?.close(); await server?.stop(); });

test("register a new account", async () => {
  await p.go("/register");
  await p.fill("#username", uname);
  await p.fill("#display_name", "Test Er");
  await p.fill("#password", "ayam-goreng-berempah");
  await p.fill("#email", `${uname}@example.org`);
  await p.selectOption("#home_country", "TH");
  await Promise.all([p.waitForURL("**/welcome"), p.click("button:has-text('Create account')")]);
  assert.match(new URL(p.url()).pathname, /^\/welcome$/);
  const row = server.sql("SELECT home_country FROM users WHERE username = ?", uname);
  assert.equal(row.length, 1);
  assert.equal(row[0].home_country, "TH");
});

test("log a film with a trivia review; new accounts cannot share links", async () => {
  await p.go("/film/bad-genius-2017");
  await p.click("button[aria-label='4.5 stars']");
  await p.fill("#body", "Exam heist thriller that made me sweat more than my actual SPM exams. The pacing is relentless and the piano code is genius.");
  await p.click("text=Kuiz");
  await p.fill("input[name=trivia_question]", "What exam do they cheat on at the end?");
  for (let i = 0; i < 4; i++) await p.fill(`input[name=trivia_option_${i}]`, ["SAT-like STIC", "GCSE", "Driving test", "Spelling bee"][i]);
  await p.fill("textarea[name=links]", "https://letterboxd.com/x/film/bad-genius/\nhttps://evil.example.com/javascript:alert(1)");
  await p.click("button:has-text('Publish review')");
  await p.waitForSelector("text=New accounts can share links");
  assert.match(new URL(p.url()).pathname, /^\/film\/bad-genius-2017/, "stays on the film page after the links error");

  await p.fill("textarea[name=links]", "");
  await Promise.all([p.waitForURL("**/review/**"), p.click("button:has-text('Publish review')")]);
  assert.match(new URL(p.url()).pathname, /^\/review\/\d+$/);
  const reviewId = Number(new URL(p.url()).pathname.split("/").pop());
  const rows = server.sql("SELECT r.id FROM reviews r JOIN users u ON u.id = r.user_id WHERE u.username = ? AND r.id = ?", uname, reviewId);
  assert.equal(rows.length, 1, "review stored for the new user");
});

test("play another member's trivia (review 1)", async () => {
  await p.go("/review/1");
  await p.click("button:has-text('1980 Olympics')");
  await p.waitForSelector("text=Betul! Spot on.");
  assert.match(await p.locator("main section.card").first().innerText(), /Betul! Spot on\./);
});

test("guess-the-rating hides the rating until a guess is locked in (review 2)", async () => {
  await p.go("/review/2");
  assert.ok((await p.locator("text=rating hidden").count()) > 0, "rating hidden before guessing");
  await p.click("section button[aria-label='5 stars']");
  await p.click("button:has-text('Lock in guess')");
  await p.waitForSelector("text=Their rating");
  assert.ok((await p.locator("text=Their rating").count()) > 0);
});

test("shop: buy an avatar and equip it in the studio", async () => {
  await p.go("/kedai");
  const kp = async () => Number((await p.locator("header").innerText()).match(/([\d,]+)\s*KP/)?.[1].replace(/,/g, ""));
  const kp0 = await kp();
  assert.ok(Number.isFinite(kp0), "header shows a KP balance");
  await p.locator(".shop-card", { hasText: "Sen the Lotus" }).locator("button").click();
  await p.waitForTimeout(1200);
  await p.go("/kedai");
  assert.ok((await kp()) < kp0, "buying spends KP");
  await p.go("/studio");
  await p.click("button:has-text('🙂 Avatar')");
  await p.click("button:has-text('Sen the Lotus')");
  await p.click("button:has-text('Save profile')");
  await p.waitForSelector("text=Profile saved!");
  assert.equal(server.sql("SELECT avatar_item FROM users WHERE username = ?", uname)[0].avatar_item, "av_lotus");
  assert.equal((await p.go(`/u/${uname}`)).status(), 200);
});

test("cinema: demo ticket, redeem once, duplicate rejected", async () => {
  await p.go("/cinemas");
  const demo = p.locator("section", { hasText: "Demo box office" });
  await demo.locator("select[name=chain]").selectOption("SSC");
  await demo.locator("select[name=film_id]").selectOption({ label: "🇹🇭 How to Make Millions Before Grandma Dies" });
  await demo.locator("input[name=amount]").fill("220");
  await demo.locator("button:has-text('Buy ticket')").click();
  await demo.locator(".font-mono").first().waitFor();
  const code = await demo.locator(".text-2xl.font-mono").innerText();
  assert.match(code.trim(), /^SSC-[0-9A-Z]{6}-[0-9A-Z]{2}$/);

  await demo.locator("button:has-text('Claim points')").click();
  await p.waitForSelector("text=local film bonus");
  assert.match(await demo.locator("p.text-emerald-300").innerText(), /^\+\d+ KP \(local film bonus ×2!\)/);

  await demo.locator("button:has-text('Claim points')").click();
  await p.waitForSelector("text=already claimed");
  assert.ok((await p.locator("text=already claimed").count()) > 0);
});

test("link a cinema membership", async () => {
  const linkForm = p.locator("section", { hasText: "Linked memberships" });
  await linkForm.locator("select[name=chain]").selectOption("LPD");
  await linkForm.locator("input[name=member_ref]").fill("LP" + uname.slice(-6));
  await linkForm.locator("button:has-text('Link membership')").click();
  await p.waitForSelector("text=Future purchases earn KP");
  assert.ok((await p.locator("text=Future purchases earn KP").count()) > 0);
});

test("easter eggs: konami, makan, logo x7, kopitiam, lanterns", async () => {
  await p.go("/");
  await p.waitForTimeout(1500);
  for (const k of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) await p.keyboard.press(k);
  await p.waitForSelector("text=Secret found: Cheat Code Champion");
  await p.keyboard.type("makan");
  await p.waitForSelector("text=Secret found: Sudah Makan?");
  for (let i = 0; i < 7; i++) await p.click("header a >> span.wiggle");
  await p.waitForSelector("text=Secret found: Durian Whisperer");

  await p.go("/kopitiam");
  await p.waitForSelector("text=Secret found: Kopitiam Regular");
  // Each lantern toggles itself and its neighbours; find the presses that light all seven.
  const start = [0, 1, 0, 0, 1, 0, 0];
  let sol = null;
  for (let mask = 0; mask < 128 && sol === null; mask++) {
    const s = [...start];
    for (let i = 0; i < 7; i++) if (mask & (1 << i)) for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j < 7) s[j] ^= 1;
    if (s.every(Boolean)) sol = mask;
  }
  assert.notEqual(sol, null, "lantern puzzle has a solution");
  for (let i = 0; i < 7; i++) if (sol & (1 << i)) await p.click(`button[aria-label^='Lantern ${i + 1} ']`);
  await p.waitForSelector("text=Secret found: Lantern Keeper");
  await p.waitForTimeout(1200);

  const got = server.sql("SELECT ua.achievement_id id FROM user_achievements ua JOIN users u ON u.id = ua.user_id WHERE u.username = ?", uname).map((r) => r.id);
  for (const id of ["egg_konami", "egg_makan", "egg_durian", "egg_kopitiam", "egg_lantern", "egg_hunter"]) assert.ok(got.includes(id), `${id} unlocked`);

  await p.go("/achievements");
  assert.match(await p.locator("h1 + p").innerText(), /Some are secret/);
  const [done, total] = (await p.locator("main .card .font-display.text-3xl").innerText()).replace(/\s/g, "").split("/").map(Number);
  assert.ok(Number.isInteger(done) && Number.isInteger(total) && total > 0, "done/total shape");
  assert.ok(done >= 6 && done <= total, `at least the 6 egg achievements unlocked (${done}/${total})`);
  assert.deepEqual(b.errors, []);
});
